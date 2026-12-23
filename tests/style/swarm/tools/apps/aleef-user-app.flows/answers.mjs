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

const BREEDS = {
  dog: [[1, 'Golden Retriever'], [2, 'Labrador Retriever'], ['br-dog-2', 'German Shepherd'], [4, 'Belgian Malinois'], [5, 'Rottweiler'], ['br-dog-1', 'Beagle']],
  cat: [[59, 'Egyptian Mau'], [60, 'Arabian Mau'], ['br-cat-1', 'Persian'], [62, 'Himalayan'], ['br-cat-2', 'Siamese']],
  bird: [[100, 'Budgerigar (Budgie)'], [101, 'Cockatiel'], [102, 'Lovebird'], [103, 'African Grey Parrot'], [104, 'Macaw']],
  rabbit: [[119, 'Holland Lop'], [120, 'Mini Lop'], [121, 'French Lop'], [122, 'English Lop'], [123, 'Netherland Dwarf']],
  hamster: [[137, 'Syrian Hamster'], [138, 'Dwarf Campbell Hamster'], [139, 'Winter White Hamster'], [140, 'Roborovski Hamster'], [141, 'Chinese Hamster']],
  guinea_pig: [[145, 'American Guinea Pig'], [146, 'Abyssinian Guinea Pig'], [147, 'Peruvian Guinea Pig'], [148, 'Teddy Guinea Pig'], [149, 'Silkie Guinea Pig']],
  fish: [[154, 'Goldfish'], [155, 'Betta'], [156, 'Guppy'], [157, 'Molly'], [158, 'Platy']],
  reptile: [[171, 'Bearded Dragon'], [172, 'Leopard Gecko'], [173, 'Crested Gecko'], [174, 'Tokay Gecko'], [175, 'Green Iguana']],
  turtle: [[187, 'Red-Eared Slider'], [188, 'Yellow-Bellied Slider'], [189, 'Painted Turtle'], [190, 'African Sideneck Turtle'], [191, 'Russian Tortoise']],
  horse: [[197, 'Arabian'], [198, 'Thoroughbred'], [199, 'Quarter Horse'], [200, 'Friesian'], [201, 'Andalusian']],
  other: [[210, 'Unspecified']],
};
const COLORS = {
  dog: [[1, 'Black', '#242424'], [2, 'White', '#F9F6F0'], ['co-dog-1', 'Brown', '#78442D'], [4, 'Chocolate', '#4D2E21'], [5, 'Cream', '#EAD6B1'], [6, 'Golden', '#D4A342']],
  cat: [['co-cat-2', 'Black', '#242424'], [15, 'White', '#F8F7F3'], [16, 'Gray', '#86898C'], [17, 'Blue-gray', '#6C8091'], ['co-cat-1', 'Orange', '#DE8B41'], [19, 'Cream', '#E8D7AC']],
  bird: [[29, 'Green', '#5F984A'], [30, 'Blue', '#4F83BA'], [31, 'Yellow', '#F0CE47'], [32, 'Red', '#C74D48'], [33, 'Orange', '#EFA14F'], [34, 'White', '#F7F6F1']],
  rabbit: [[39, 'White', '#F5F3ED'], [40, 'Black', '#292929'], [41, 'Brown', '#79533D'], [42, 'Gray', '#939597'], [43, 'Cream', '#EAD9B6'], [44, 'Tan', '#BD9567']],
  hamster: [[48, 'Golden', '#CFA254'], [49, 'Brown', '#8D603C'], [50, 'Black', '#282828'], [51, 'White', '#F5F5F2'], [52, 'Cream', '#EAD9B8'], [53, 'Gray', '#9D9D9D']],
  guinea_pig: [[55, 'Brown', '#876040'], [56, 'Black', '#282828'], [57, 'White', '#F5F5F2'], [58, 'Golden', '#CDA557'], [59, 'Cream', '#E8D6AF'], [60, 'Gray', '#949494']],
  fish: [[62, 'Gold', '#DCB141'], [63, 'Silver', '#C3C7CC'], [64, 'Red', '#D95D58'], [65, 'Blue', '#5A92D0'], [66, 'Black', '#272727'], [67, 'White', '#F5F5F3']],
  reptile: [[72, 'Green', '#59865C'], [73, 'Brown', '#897254'], [74, 'Tan', '#B8A07A'], [75, 'Gray', '#969B98'], [76, 'Black', '#282828'], [77, 'Yellow', '#DDC765']],
  turtle: [[81, 'Green', '#62875B'], [82, 'Olive', '#777A4D'], [83, 'Brown', '#806A4B'], [84, 'Gray', '#979894'], [85, 'Black', '#2E302B'], [86, 'Yellow', '#D5BA63']],
  horse: [[88, 'Bay', '#845138'], [89, 'Chestnut', '#AE6B40'], [90, 'Black', '#292929'], [91, 'Gray', '#A4A5A5'], [92, 'White', '#F4F4EF'], [93, 'Palomino', '#D4AE69']],
  other: [[98, 'White', '#F7F7F3'], [99, 'Black', '#292929'], [100, 'Brown', '#886249'], [101, 'Gray', '#989898'], [102, 'Golden', '#CDA650'], [103, 'Green', '#679569']],
};
const perSpecies = (table, row) => Object.entries(table).flatMap(([species_code, rows]) => rows.map((r, sort_order) => ({ species_code, sort_order, ...row(r) })));
export const CATALOG = {
  pet_species: [
    ['dog', 'Dog', 'كلب', '🐕'],
    ['cat', 'Cat', 'قط', '🐈'],
    ['bird', 'Bird', 'طائر', '🐦'],
    ['rabbit', 'Rabbit', 'أرنب', '🐇'],
    ['hamster', 'Hamster', 'هامستر', '🐹'],
    ['guinea_pig', 'Guinea pig', 'خنزير غينيا', '🐹'],
    ['fish', 'Fish', 'سمك', '🐠'],
    ['reptile', 'Reptile', 'زاحف', '🦎'],
    ['turtle', 'Turtle', 'سلحفاة', '🐢'],
    ['horse', 'Horse', 'حصان', '🐴'],
    ['other', 'Other', 'أخرى', '🐾'],
  ].map(([code, name_en, name_ar, icon], sort_order) => ({ code, name_en, name_ar, icon, sort_order })),
  pet_breeds: perSpecies(BREEDS, ([id, name]) => ({ id, name_en: name, name_ar: name })),
  pet_colors: perSpecies(COLORS, ([id, name, hex_code]) => ({ id, name_en: name, name_ar: name, hex_code })),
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
    return { status: 409, body: { code: "23505", message: 'duplicate key value violates unique constraint "idx_unique_active_appointment_slot"', details: null, hint: null } };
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
