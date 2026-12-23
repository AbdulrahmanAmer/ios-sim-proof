import { refuse } from './lib.mjs';

const PHONE_SHAPE = /^[0-9٠-٩۰-۹+(). -]{0,30}$/;
const SERVER_PHONE = /^(01[0125][0-9]{8}|0[23][0-9]{8}|0[4-9][0-9]{8})$/;
const MAP_PIN = /^https:\/\/www[.]google[.]com\/maps[?]q=-?[0-9]+([.][0-9]+)?,-?[0-9]+([.][0-9]+)?$/;
const SEGMENT = /^(Sat|Sun|Mon|Tue|Wed|Thu|Fri) (24h|([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9])$/;
const BRANCH_FIELDS = ['address', 'governorate', 'phone', 'working_days', 'working_hours', 'location_url'];
const FIELD_LIMITS = { address: 500, governorate: 100, phone: 30, location_url: 180 };
const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_BYTES = 2097152;
export const GOVERNORATES = ['Cairo', 'Giza', 'Alexandria', 'Qalyubia', 'Sharqia', 'Dakahlia', 'Gharbia', 'Monufia', 'Beheira', 'Kafr El Sheikh', 'Damietta', 'Port Said', 'Ismailia', 'Suez', 'North Sinai', 'South Sinai', 'Red Sea', 'New Valley', 'Matrouh', 'Beni Suef', 'Fayoum', 'Minya', 'Assiut', 'Sohag', 'Qena', 'Luxor', 'Aswan'];

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const invalid = (message) => refuse('22023', message);
const western = (text) => text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16 % 10));
const localPhone = (text) => western(text).replace(/[(). -]/g, '').replace(/^(\+20|0020)/, '0');
const tidy = (text) => String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const baseShape = (entries, operations) => {
  if (!isObject(operations) || Buffer.byteLength(JSON.stringify(operations)) > 24000 || Object.keys(operations).some((key) => !['phone', 'branches'].includes(key)) || typeof operations.phone !== 'string' || !PHONE_SHAPE.test(operations.phone) || !isObject(operations.branches)) invalid("refused");
  for (const [id, branch] of Object.entries(operations.branches)) {
    if (!entries.some((entry) => entry.id === id) || !isObject(branch) || Object.keys(branch).some((key) => !BRANCH_FIELDS.includes(key))) invalid("refused");
    for (const [key, value] of Object.entries(branch)) {
      if (typeof value !== 'string' || value.length > (FIELD_LIMITS[key] ?? 250) || (key === 'phone' && !PHONE_SHAPE.test(value))) invalid("refused");
    }
  }
};

const openingDays = (hours) => {
  const segments = hours ? hours.split(', ') : [];
  if (segments.length < 1 || segments.length > 7) invalid("refused");
  const days = [];
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || (!segment.endsWith('24h') && segment.slice(4, 9) === segment.slice(10, 15))) invalid("refused");
    if (days.includes(segment.slice(0, 3))) invalid("refused");
    days.push(segment.slice(0, 3));
  }
  return days;
};

export const validateOperations = (t, packet, recipient, operations) => {
  const entries = packet.details.covered_branch_entries ?? [];
  baseShape(entries, operations);
  const logo = packet.branding?.recipient === recipient && t._objects.find((o) => o.bucket === 'clinic-onboarding-branding' && o.name === packet.branding.current);
  if (!entries.length || Object.keys(operations.branches).length !== entries.length || !logo || !LOGO_MIMES.includes(logo.mime) || logo.size < 1 || logo.size > MAX_LOGO_BYTES) invalid("refused");
  const result = structuredClone(operations);
  for (const [index, entry] of entries.entries()) {
    const details = operations.branches[entry.id];
    const phone = localPhone(details?.phone ?? '');
    const pin = details?.location_url ?? '';
    const signed = tidy(entry.address);
    if (!isObject(details) || !SERVER_PHONE.test(phone) || !tidy(details.address) || (signed && tidy(details.address) !== signed) || !GOVERNORATES.includes(details.governorate) || !MAP_PIN.test(pin)) invalid("refused");
    const [lat, lng] = pin.split('=')[1].split(',').map(Number);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) invalid("refused");
    if (openingDays(details.working_hours ?? '').join() !== String(details.working_days ?? '').split(', ').join()) invalid("refused");
    result.branches[entry.id].phone = phone;
    if (index === 0) result.phone = phone;
  }
  return result;
};
