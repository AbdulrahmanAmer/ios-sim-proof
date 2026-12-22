export const INVITATION_ONLY = "Aleef Pal is currently available by invitation only.";
export const COMING_SOON = "Aleef Pal is coming soon. Registration is not open yet.";

import zlib from "node:zlib";
import { randomUUID } from "node:crypto";

const fnName = (call) => call.path.startsWith("/functions/v1/") ? call.path.slice("/functions/v1/".length) : null;
const form = (text) => encodeURIComponent(text).replace(/%20/g, "+");

export const googleRefused = (call) => {
  if (call.method !== "GET" || call.path !== "/auth/v1/authorize") return null;
  const back = call.config.siteOrigin + "/auth/login#error=access_denied&error_code=unexpected_failure&error_description=" + form(INVITATION_ONLY);
  return { status: 302, headers: { location: back }, body: "" };
};

export const signUpRefused = (call) => {
  if (call.method !== "POST" || call.path !== "/auth/v1/signup") return null;
  return { status: 422, body: { code: 422, error_code: "unexpected_failure", msg: INVITATION_ONLY } };
};

const jsonFetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(8000) });

export const upsertProfile = async (call) => {
  if (call.method !== "POST" || call.path !== "/rest/v1/rpc/upsert_profile" || !call.json?.p_id) return null;
  const { p_id, ...rest } = call.json;
  const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k.replace(/^p_/, ""), v]));
  if (patch.phone) patch.phone_e164 = patch.phone;
  const r = await jsonFetch(call.upstream + "/rest/v1/profiles?id=eq." + encodeURIComponent(p_id), { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify(patch) });
  const rows = await r.json();
  return { status: 200, body: rows[0] ?? null };
};

export const CATALOG = {
  pet_species: [
    { code: 'cat', name_en: 'Cat', name_ar: 'قطة', icon: 'cat', sort_order: 1 },
    { code: 'dog', name_en: 'Dog', name_ar: 'كلب', icon: 'dog', sort_order: 2 },
  ],
  pet_breeds: [
    { id: 'br-cat-1', species_code: 'cat', name_en: 'Persian', name_ar: 'شيرازي', sort_order: 1 },
    { id: 'br-cat-2', species_code: 'cat', name_en: 'Siamese', name_ar: 'سيامي', sort_order: 2 },
    { id: 'br-dog-1', species_code: 'dog', name_en: 'Beagle', name_ar: 'بيجل', sort_order: 1 },
    { id: 'br-dog-2', species_code: 'dog', name_en: 'German Shepherd', name_ar: 'جيرمن شيبرد', sort_order: 2 },
  ],
  pet_colors: [
    { id: 'co-cat-1', species_code: 'cat', name_en: 'Orange', name_ar: 'برتقالي', hex_code: '#e8a33d', sort_order: 1 },
    { id: 'co-cat-2', species_code: 'cat', name_en: 'Black', name_ar: 'أسود', hex_code: '#222222', sort_order: 2 },
    { id: 'co-dog-1', species_code: 'dog', name_en: 'Brown', name_ar: 'بني', hex_code: '#8b5a2b', sort_order: 1 },
  ],
};
export const petCatalog = (call) => {
  if (call.method !== 'GET') return null;
  const table = call.path.startsWith('/rest/v1/') ? call.path.slice('/rest/v1/'.length) : null;
  return table && CATALOG[table] ? { status: 200, body: CATALOG[table] } : null;
};

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type, 'ascii'); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
export function makePng(w, h, [r, g, b]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PET_PNG = makePng(64, 64, [232, 163, 61]).toString('base64');

export const privateImages = (call) => call.method === 'GET' && call.path.startsWith('/storage/v1/object/authenticated/') ? { status: 200, type: 'image/png', base64: PET_PNG } : null;

export const PET_PICTURE = (supabaseUrl) => supabaseUrl + '/storage/v1/object/public/pet-images/verified/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';
export const verifyPetPhoto = (call) => {
  if (call.method !== 'POST' || fnName(call) !== 'verify-owner-pet-photo') return null;
  return { status: 200, body: { picture_url: PET_PICTURE(call.config.supabaseUrl) } };
};


export const skipReminder = async (call) => {
  if (call.method !== "POST" || call.path !== "/rest/v1/rpc/skip_vaccination_reminder" || !call.json?.p_reminder_id) return null;
  const next = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const r = await jsonFetch(call.upstream + "/rest/v1/pet_vaccination_reminder_state?id=eq." + encodeURIComponent(call.json.p_reminder_id), { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ next_due_at: next, snoozed_until: null }) });
  const rows = await r.json();
  return { status: 200, body: rows.length === 1 };
};
const rest = async (call, route, init) => (await jsonFetch(call.upstream + "/rest/v1/" + route, init)).json();
const slotOf = (time) => String(time).slice(0, 5);

export const clinicAvailability = async (call) => {
  if (call.method !== "POST" || call.path !== "/rest/v1/rpc/get_clinic_availability") return null;
  const rows = await rest(call, "appointments?clinic_id=eq." + encodeURIComponent(call.json.p_clinic_id) + "&appointment_date=eq." + call.json.p_date);
  return { status: 200, body: rows.filter((r) => !["cancelled", "rejected"].includes(r.status)).map((r) => ({ appointment_time: r.appointment_time })) };
};

export const bookAppointment = async (call) => {
  if (call.method !== "POST" || call.path !== "/rest/v1/rpc/book_appointment" || !call.json?.p_pet_id) return null;
  const a = call.json;
  const held = await rest(call, "appointments?clinic_id=eq." + encodeURIComponent(a.p_clinic_id) + "&appointment_date=eq." + a.p_appointment_date);
  if (held.some((r) => slotOf(r.appointment_time) === slotOf(a.p_appointment_time) && !["cancelled", "rejected"].includes(r.status))) {
    return { status: 400, body: { code: "P0001", message: "APPT_CONFLICT", details: null, hint: null } };
  }
  const [pet] = await rest(call, "pets?id=eq." + encodeURIComponent(a.p_pet_id));
  const [clinic] = await rest(call, "clinics?id=eq." + encodeURIComponent(a.p_clinic_id));
  const now = new Date().toISOString();
  const row = { user_id: call.userId, pet_id: a.p_pet_id, clinic_id: a.p_clinic_id, appointment_date: a.p_appointment_date, appointment_time: a.p_appointment_time, service_type: a.p_service_type ?? null, notes: a.p_notes ?? null, status: "pending", responded_at: null, created_at: now, updated_at: now, clinic_name: clinic?.name ?? null, pet_name: pet?.name ?? null, pet_species: pet?.species ?? null, owner_name: pet?.owner_name ?? null };
  const made = await rest(call, "appointments", { method: "POST", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify(row) });
  return { status: 200, body: made };
};

export const getUserAppointments = async (call) => {
  if (call.method !== "POST" || call.path !== "/rest/v1/rpc/get_user_appointments") return null;
  if (!call.userId) return { status: 401, body: { code: "PGRST301", message: "JWT required" } };
  return { status: 200, body: await rest(call, "appointments?user_id=eq." + encodeURIComponent(call.userId)) };
};

const fnBody = (call) => call.json ?? {};

export const createPaymobIntention = async (call) => {
  if (call.method !== "POST" || fnName(call) !== "create-paymob-intention") return null;
  const b = fnBody(call);
  const [plan] = await rest(call, "pricing_tiers?slug=eq." + encodeURIComponent(b.planId ?? ""));
  if (!plan) return { status: 400, body: { error: "unknown plan " + b.planId } };
  if (b.amountMinor !== Math.round(plan.annual_price * 100)) return { status: 400, body: { error: "amount does not match the plan price" } };
  const url = call.config.publicOrigin + "/__paymob/checkout?orderRef=" + encodeURIComponent(b.orderRef) + "&amount=" + b.finalAmountMinor;
  return { status: 200, body: { checkout_url: url, orderRef: b.orderRef, amount: b.finalAmountMinor ?? b.amountMinor, currency: b.currency, paid_with_wallet: false } };
};

export const finalizeMembership = async (call) => {
  if (call.method !== "POST" || fnName(call) !== "finalize-membership-payment") return null;
  const ref = String(fnBody(call).orderRef ?? "");
  if (!call.userId) return { status: 401, body: { error: "not signed in" } };
  const payment = await (await jsonFetch(call.self + "/functions/v1/get-paymob-payment-status?orderRef=" + encodeURIComponent(ref))).json().catch(() => ({}));
  if (payment.status !== "paid") return { status: 409, body: { success: false, error: "the payment is not paid" } };
  const slug = (ref.match(/membership_([a-z0-9]+)_/) ?? [])[1] ?? "";
  const [plan] = await rest(call, "pricing_tiers?slug=eq." + encodeURIComponent(slug));
  if (!plan) return { status: 400, body: { success: false, error: "unknown plan in " + ref } };
  const mine = await rest(call, "memberships?user_id=eq." + encodeURIComponent(call.userId));
  const today = new Date(), day = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);
  if (mine.some((m) => m.status === "active" && m.expiry_date >= day(0))) return { status: 200, body: { success: true, orderRef: ref, alreadyProcessed: true } };
  await rest(call, "memberships", { method: "POST", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ id: randomUUID(), user_id: call.userId, plan_name: plan.name, status: "active", price: plan.annual_price, start_date: day(0), expiry_date: day(365), auto_renew: false, created_at: today.toISOString() }) });
  return { status: 200, body: { success: true, orderRef: ref, alreadyProcessed: false } };
};

export const validateCoupon = (call) => {
  if (call.method !== "POST" || fnName(call) !== "validate-coupon") return null;
  const { code = "", amountMinor = 0 } = fnBody(call);
  if (/^boom$/i.test(code)) return { status: 500, body: { error: "coupon service failed" } };
  if (/^save10$/i.test(code)) return { status: 200, body: { valid: true, coupon_id: "coupon-10", coupon_name: "SAVE10", discount_type: "percentage", discount_percentage: 10, discount_amount_minor: Math.round(amountMinor * 0.1) } };
  return { status: 200, body: { valid: false, reason: "coupon_invalid" } };
};

const suiteAgent = () => (process.env.SUITE_AGENT_URL ? '<script src="' + process.env.SUITE_AGENT_URL + '"></script>' : "");
export const paymobPage = (call) => {
  if (call.method !== "GET" || call.path !== "/__paymob/checkout") return null;
  const ref = new URLSearchParams(call.search).get("orderRef") ?? "";
  const back = (prefix) => call.config.siteOrigin + "/payments/paymob/return?orderRef=" + encodeURIComponent(prefix + ref);
  return { html: '<!doctype html>' + suiteAgent() + '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paymob (fake)</title><h1>Paymob checkout (fake)</h1><p id="order">' + ref.replace(/[<>&]/g, "") + '</p><p><a id="pay-paid" href="' + back("PAID-") + '">Pay</a></p><p><a id="pay-pending" href="' + back("WAIT-") + '">Stay pending</a></p><p><a id="pay-failed" href="' + back("FAIL-") + '">Decline</a></p>' };
};

export const INSERT_DEFAULTS = {
  pet_vaccinations: () => ({ custom_name: null, custom_interval_months: null, next_due_at: null, post_series_interval_months_override: null, notes: null, qr_session_id: null, status: "active", updated_at: new Date().toISOString() }),
};
export const withInsertDefaults = (table, rows, defaults = INSERT_DEFAULTS) => (defaults[table] ? rows.map((row) => ({ ...defaults[table](), ...row })) : rows);
const FORWARDED = ["accept", "prefer", "authorization", "apikey", "accept-profile", "content-profile"];
export const insertWithDatabaseDefaults = async (call) => {
  const table = call.method === "POST" && call.path.startsWith("/rest/v1/") ? call.path.slice("/rest/v1/".length) : null;
  if (!table || !INSERT_DEFAULTS[table] || call.json === undefined || call.json === null) return null;
  const many = Array.isArray(call.json);
  const rows = withInsertDefaults(table, many ? call.json : [call.json]);
  const headers = { "content-type": "application/json" };
  for (const name of FORWARDED) if (call.headers?.[name]) headers[name] = call.headers[name];
  const r = await jsonFetch(call.upstream + call.url, { method: "POST", headers, body: JSON.stringify(many ? rows : rows[0]) });
  const text = await r.text();
  let body; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: r.status, body };
};

export const defaults = [insertWithDatabaseDefaults, googleRefused, signUpRefused, upsertProfile, petCatalog, verifyPetPhoto, privateImages, skipReminder, clinicAvailability, bookAppointment, getUserAppointments, createPaymobIntention, finalizeMembership, validateCoupon, paymobPage];
