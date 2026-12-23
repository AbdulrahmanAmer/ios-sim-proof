import { PETS, fakeCameraScript } from "../flows/kit.mjs";

const DESK = "c1111111-1111-4111-8111-111111111111";
const PET = "/app/pets/" + PETS.mishmish.id;
const PROPOSAL = "/agreement/propose#" + "a".repeat(64);
const codeOf = (hex) => Buffer.from(hex, "hex").toString("base64url");
const OFFER_CODE = codeOf("a".repeat(64));
const SIGNING_CODE = codeOf("d1000000000040008000000000000001" + "b".repeat(64));
const shortLink = (name, code) => "/agreement/" + name + "#" + code;
const invitedInLanguage = async (c) => { await c.api.send("/rest/v1/_proposals?token=eq." + "a".repeat(64), { method: "PATCH", body: { language: c.lang } }); };
const SIGNING = "/agreement/sign#d1000000-0000-4000-8000-000000000001." + "b".repeat(64);

const tap = (...keys) => async (c) => {
  for (const key of keys) await c.tap(c.t(key));
};
const visit = async (c) => { await c.api.rpc("start_clinic_visit", { p_pet_id: PETS.mishmish.id, p_owner_id: PETS.mishmish.ownerId, p_clinic_id: "c1111111-1111-4111-8111-111111111111" }); };
const lookUp = (code) => async (c) => {
  await c.type(c.t("scanDesk.id_label"), code);
  await c.tap(c.t("scanDesk.id_find"));
  await c.sleep(1500);
};
const press = (...keys) => async (c) => {
  for (const key of keys) { await c.tap(c.t(key)); await c.sleep(700); }
};
const checkIn = async (c) => { await lookUp(PETS.mishmish.code)(c); await press("checkIn.start")(c); await c.sleep(1200); };
const petFile = async (c) => { await checkIn(c); await press("checkIn.open_file")(c); await c.sleep(1200); };
const wizardTo = (step) => async (c) => {
  await petFile(c);
  await press("visitCare.complete")(c);
  if (step === "record") return;
  await c.type(c.t("visitCare.diagnosis"), "Healthy, light tartar");
  await press("visitCare.save_record")(c);
  await c.sleep(1200);
  if (step === "documents") return;
  await press("visitCare.next")(c);
  if (step === "checkout") await press("visitCare.follow_up_no")(c);
};
const cairo = (minutes) => new Date(Date.now() + minutes * 60000).toLocaleString("sv-SE", { timeZone: "Africa/Cairo" }).split(" ");
const freshRequest = async (c) => { const now = new Date(Date.now() - 2 * 60000).toISOString(); await c.patch("_requests?id=eq.rq1", { created_at: now, updated_at: now }); };
const busyDesk = async (c) => {
  await freshRequest(c);
  const [today] = cairo(0);
  const [yesterday] = cairo(-24 * 60);
  const [later] = cairo(5 * 24 * 60);
  const justNow = new Date(Date.now() - 3 * 60000).toISOString();
  const of = (pet) => ({ id: pet.id, name: pet.name, species: pet === PETS.rex ? "dog" : "cat", breed: "Baladi", owner_name: pet.owner, owner_phone: "01000000000" });
  const booked = (id, pet, date, time, status, more = {}) => ({ id, clinic_id: DESK, inferred_clinic_id: DESK, patient_id: pet.id, pet_id: pet.id, appointment_date: date, appointment_time: time, service_type: "checkup", status, notes: "", is_follow_up: false, archived_at: null, created_at: yesterday + "T08:00:00Z", updated_at: yesterday + "T08:00:00Z", pet: of(pet), ...more });
  await c.seed("_appts", [booked("bz1", PETS.luna, yesterday, "17:00:00", "confirmed", { pet_name: PETS.luna.name, owner_name: PETS.luna.owner, owner_phone: "01000000000", unattended_flagged_at: yesterday + "T15:20:00Z", unattended_owner_notified_at: null }), booked("bz2", PETS.luna, today, "23:30:00", "scheduled", { service_type: "surgery" }), booked("bz3", PETS.rex, later, "09:30:00", "cancelled", { service_type: "xray" }), booked("bz4", PETS.mishmish, later, "10:00:00", "no-show", { service_type: "grooming" })]);
  const asked = (id, pet, more) => ({ id, clinic_id: DESK, pet_id: pet.id, pet_name: pet.name, pet_species: of(pet).species, pet_breed: "Baladi", owner_id: pet.ownerId, owner_name: pet.owner, owner_phone: "01000000000", service_type: "vaccination", preferred_date: later, preferred_time_slot: "12:00:00", notes: null, status: "pending", created_at: justNow, updated_at: justNow, subscription_active: false, ...more });
  await c.seed("_requests", [asked("bz5", PETS.luna, { status: "counter_proposed", proposed_by: PETS.luna.ownerId, proposed_date: later, proposed_time: "15:30:00", proposed_at: yesterday + "T09:00:00Z" }), asked("bz6", PETS.mishmish, { status: "counter_proposed", proposed_by: "u2", proposed_date: later, proposed_time: "16:00:00", proposed_at: yesterday + "T09:00:00Z" }), asked("bz7", PETS.rex, { preferred_date: yesterday })]);
  const back = (id, pet, more) => ({ ...asked(id, pet, { status: "scheduled" }), patient_id: pet.id, is_follow_up: true, appointment_date: later, appointment_time: "11:00:00", owner_confirmation_status: "pending", original_appointment_id: "ap1", original_appointment_date: yesterday, original_appointment_time: "09:00:00", original_service_type: "surgery", archived_at: null, ...more });
  await c.seed("_followUps", [back("bz8", PETS.luna, { status: "cancelled", cancellation_source: "owner_declined", owner_confirmation_status: "declined", owner_decline_reason: "We travel that week", cancelled_at: yesterday + "T10:00:00Z" }), back("bz9", PETS.rex, { status: "cancelled", cancellation_source: "clinic", cancellation_reason: "The vet is away", cancelled_at: yesterday + "T10:00:00Z" })]);
};
const todayBecomes = (change) => async (c) => { const [today] = cairo(0); await c.patch(`_appts?appointment_date=eq.${today}`, change); };
const slowDay = (day) => async (c) => {
  if (day) await day(c);
  await c.page.goto(c.origin + "/app/dashboard");
  await c.page.settle(20000, 800, null);
  await c.api.send("/__dev/fault", { body: { match: "rpc/get_clinic_", delayMs: 30000, times: 9 } });
};
const contactLater = async (c) => { await c.patch("_pets?id=eq." + PETS.mishmish.id, { contact_after_check_in: true }); };
const cameOrNot = async (c) => { await c.patch("_pets?id=eq." + PETS.luna.id, { been_here: false }); await c.patch("_pets?id=eq." + PETS.mishmish.id, { been_here: true }); };
const nullOwner = async (c) => {
  const empty = Object.fromEntries(["breed", "breed_type", "age", "date_of_birth", "weight", "color", "gender", "image_url", "medical_history", "vaccination_records", "notes", "visit_reason", "owner_name", "owner_email", "owner_phone", "file_right"].map((field) => [field, null]));
  await c.patch("_pets?id=eq." + PETS.luna.id, { ...empty, been_here: false, checked_out: true });
  await c.patch("_pets?id=eq." + PETS.rex.id, { ...empty, been_here: true, checked_out: true });
};
const closedFile = { match: "rpc/get_pet_", status: 403, times: 99 };
const kindOf = (petId, species) => async (c) => {
  await c.patch("_pets?id=eq." + petId, { species });
  await c.patch("_appts?id=eq.ap1", { pet_species: species, pet: { id: petId, name: "Mishmish", species, breed: "Persian", owner_name: "Dina Sample", owner_phone: "01000000000" } });
};
const onlyToday = (appointment) => async (c) => { await c.patch("_appts?id=eq." + (appointment === "ap1" ? "ap2" : "ap1"), { status: "cancelled" }); };
const inTurn = (...steps) => async (c) => { for (const step of steps) await step(c); };
const dark = async (c) => { await c.page.init("try { localStorage.setItem('theme', 'dark'); } catch (e) {}"); };
const narrow = async (c) => { if (c.width < 600) await c.page.viewport(320, 1400); };
const deskMenu = async (c) => { await c.press(c.t("desk.act.change")); };
const fromDeskMenu = (word) => async (c) => { await deskMenu(c); await c.sleep(400); await c.tap(c.t("desk.act." + word)); };
const staffMenu = async (c) => { await c.press(c.t("team.options")); };
const signingStep = (step) => async (c) => {
  await c.tap(c.t("agreement_sign_next"));
  await c.sleep(1200);
  await c.page.eval("(() => { const name = Object.keys(localStorage).find((key) => key.startsWith('aleef:clinic:agreement-registration:')); if (!name) return false; localStorage.setItem(name, JSON.stringify({ ...JSON.parse(localStorage.getItem(name)), reviewStep: " + step + " })); location.reload(); return true; })()");
  await c.sleep(3000);
};

const launch = (settings, over = {}) => async (c) => {
  const answer = { required: true, allowed: false, active: true, can_manage: false, settings, ...over };
  await c.page.init("(() => { const real = window.fetch; window.fetch = (to, ...rest) => String(to?.url ?? to).includes('aleef_prelaunch_status') ? Promise.resolve(new Response(" + JSON.stringify(JSON.stringify(answer)) + ", { status: 200, headers: { 'content-type': 'application/json' } })) : real(to, ...rest); })()");
};
const dueVaccines = async (c) => {
  const due = [[PETS.rex, "dog", "Rabies", "السعار", -12], [PETS.mishmish, "cat", "FVRCP", "ثلاثي القطط", -5], [PETS.luna, "cat", "Rabies", "السعار", 0], [PETS.rex, "dog", "DHPP", "خماسي الكلاب", 4], [PETS.mishmish, "cat", "Rabies", "السعار", 19], [PETS.luna, "cat", "FeLV", "لوكيميا القطط", 26]];
  const bucketOf = (days) => (days < 0 ? "overdue" : days <= 7 ? "due_this_week" : "upcoming_30d");
  const list = due.map(([pet, species, en, ar, days], at) => ({ reminder_id: "due" + at, pet_id: pet.id, pet_name: pet.name, pet_species: species, pet_image_url: null, owner_id: pet.ownerId, owner_name: pet.owner, owner_phone: at === 5 ? null : "01000000000", vaccine_id: "v1", vaccine_name_en: en, vaccine_name_ar: ar, custom_name: null, next_due_at: cairo(days * 24 * 60)[0], days_until_due: days, bucket: bucketOf(days) }));
  const answer = JSON.stringify({ success: true, overdue: 2, due_this_week: 2, upcoming_30d: 2, list });
  await c.page.init("(() => { const real = window.fetch; window.fetch = (to, ...rest) => String(to?.url ?? to).includes('get_clinic_vaccination_reminders_summary') ? Promise.resolve(new Response(" + JSON.stringify(answer) + ", { status: 200, headers: { 'content-type': 'application/json' } })) : real(to, ...rest); })()");
};
const doorSteps = (...steps) => async (c) => {
  for (const [does, css, text] of steps) {
    await c.page.waitFor("!!document.querySelector(" + JSON.stringify(css) + ")", 8000);
    if (does === "type") await c.page.type(css, text); else await c.page.click(css);
    await c.sleep(700);
  }
};
const NEXT = ".dk-porch__page form button[type=submit]";
const toClinic = [["click", ".dk-porch__page .dk-keys--stays button"]];
const toBranches = [...toClinic, ["type", "#draft-clinic", "Nile Paws Clinic"], ["type", "#draft-signer", "Sami Signer"], ["click", NEXT]];
const toDiscounts = [...toBranches, ["type", "[id^=draft-branch-]", "Maadi"], ["click", NEXT]];
const toSign = [...toDiscounts, ["type", ".dk-porch__page input[type=number]", "15"], ["click", NEXT]];
const toFile = [...toSign, ["click", ".dk-porch__page section button"]];
const toDetails = [...toFile, ["click", "#draft-consent"], ["click", ".dk-porch__page button:has(svg[class*=file-check])"]];

const KEPT = "aleef:clinic:unsigned-draft:v1:bbbbbbbb-0000-4000-8000-000000000008:answers";
const HOURS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, hours: day === "Friday" ? "Closed" : "9:00 AM - 11:00 PM" }));
const CLINIC_TYPED = { name: "Nile Paws Clinic", type: "veterinary", address: "15 El-Tahrir St, Dokki", governorate: "Giza", phone: "01012345678", email: "desk@example.invalid", description: "", mapLink: "", services: ["consultations", "vaccinations", "surgery"], hours: JSON.stringify(HOURS) };
const typedBefore = async (c) => { await c.page.init("sessionStorage.getItem('" + KEPT + "') || sessionStorage.setItem('" + KEPT + "', " + JSON.stringify(JSON.stringify({ savedAt: Date.now(), clinic: CLINIC_TYPED })) + ")"); };
const toClinicStep = [...toDetails, ["type", "#phone", "01012345678"], ["click", NEXT]];
const toReview = [...toClinicStep, ["click", NEXT]];

const approvalByHand = async (c) => { await c.api.send("/rest/v1/maintenance_settings?key=eq.clinic_auto_approval", { method: "DELETE" }); await c.api.send("/rest/v1/maintenance_settings", { method: "POST", body: [{ key: "clinic_auto_approval", active: true, value: { enabled: false } }] }); await typedBefore(c); };
const withoutPhoto = async (c) => {
  await c.patch("_pets?id=eq." + PETS.luna.id, { image_url: null });
  await c.api.refuseWith({ match: "rpc/get_clinic_pet_pictures", status: 200, body: { success: true, data: [] }, times: 1000 });
};
const doorDark = (more) => async (c) => { await c.page.init("localStorage.setItem('theme', 'dark')"); if (more) await more(c); };

export const SCREENS = [
  ["S-A01", "sign-in-welcome", { path: "/auth/signin" }],
  ["S-A02", "sign-in-form", { path: "/auth/signin?form" }],
  ["S-A03", "forgot-password", { path: "/auth/forgot-password" }],
  ["S-A04", "reset-password", { path: "/reset-password" }],
  ["S-A06", "pending-approval", { as: "pending", path: "/pending-approval" }],
  ["S-A07", "access-denied", { as: "rejected", path: "/access-denied" }],
  ["S-A08", "account-deleted", { as: "deleted", path: "/account-deleted" }],
  ["S-A09", "account-suspended", { as: "suspended", path: "/account-suspended" }],
  ["S-A10", "select-clinic", { as: "twoClinics", path: "/select-clinic" }],
  ["S-A11", "not-found", { path: "/no-such-page" }],
  ["S-A12", "app-shell-menu", { as: "owner", path: "/app/dashboard" }],
  ["S-A13", "notifications", { as: "owner", path: "/app/notifications" }],
  ["S-A13", "notifications-clear-all-dialog", { as: "owner", path: "/app/notifications", then: tap("notifications.clearAll") }],
  ["S-A15", "checking-availability", { path: "/auth/signin", fault: { match: "aleef_prelaunch_status", delayMs: 30000 }, early: true }],
  ["S-A16", "unavailable", { path: "/auth/signin", fault: { match: "aleef_prelaunch_status", status: 500, times: 99 } }],
  ["S-B01", "get-started-account", { path: "/get-started" }],
  ["S-A16", "maintenance", { path: "/auth/signin", before: launch({ mode: "maintenance" }, { required: false, allowed: true, active: false }) }],
  ["S-A17", "coming-soon", { path: "/get-started", before: launch({ mode: "coming_soon", countdown_target: "2027-01-01T00:00:00+02:00" }) }],
  ["S-A17", "not-invited", { path: "/get-started", before: launch({}) }],
  ["S-B02", "get-started-terms", { as: "signer", path: "/get-started" }],
  ["S-A02", "sign-in-form-dark", { path: "/auth/signin?form", before: doorDark() }],
  ["S-A06", "pending-approval-dark", { as: "pending", path: "/pending-approval", before: doorDark() }],
  ["S-A17", "coming-soon-dark", { path: "/get-started", before: doorDark(launch({ mode: "coming_soon", countdown_target: "2027-01-01T00:00:00+02:00" })) }],
  ["S-B02", "draft-discounts-dark", { as: "signer", path: "/get-started", before: doorDark(), then: doorSteps(...toDiscounts, ["click", ".dk-porch__page details summary"]) }],
  ["S-B04", "get-started-review-dark", { as: "signer", path: "/get-started", before: doorDark(typedBefore), then: doorSteps(...toReview) }],
  ["S-B02", "draft-clinic", { as: "signer", path: "/get-started", then: doorSteps(...toClinic, ["click", NEXT]) }],
  ["S-B02", "draft-branches", { as: "signer", path: "/get-started", then: doorSteps(...toBranches) }],
  ["S-B02", "draft-discounts", { as: "signer", path: "/get-started", then: doorSteps(...toDiscounts, ["click", ".dk-porch__page details summary"]) }],
  ["S-B02", "draft-sign", { as: "signer", path: "/get-started", then: doorSteps(...toSign) }],
  ["S-B02", "draft-file", { as: "signer", path: "/get-started", then: doorSteps(...toFile) }],
  ["S-B01", "get-started-person", { as: "signer", path: "/get-started", then: doorSteps(...toDetails, ["click", NEXT]) }],
  ["S-B03", "get-started-clinic", { as: "signer", path: "/get-started", before: typedBefore, then: doorSteps(...toClinicStep) }],
  ["S-B03", "get-started-clinic-empty", { as: "signer", path: "/get-started", then: doorSteps(...toClinicStep, ["click", NEXT]) }],
  ["S-B04", "get-started-review", { as: "signer", path: "/get-started", before: typedBefore, then: doorSteps(...toReview) }],
  ["S-B05", "get-started-sent", { as: "signer", path: "/get-started", before: approvalByHand, then: doorSteps(...toReview, ["click", NEXT]) }],
  ["S-E08", "get-started-invited", { as: "invited", path: "/get-started" }],
  ["S-L01", "link-offer-out", { path: shortLink("nile-paws-clinic", OFFER_CODE), before: invitedInLanguage }],
  ["S-L01", "link-wrong-code-out", { path: shortLink("nile-paws-clinic", OFFER_CODE.slice(0, -2)) }],
  ["S-L01", "link-old-broken-out", { path: "/agreement/propose#" + "a".repeat(62) }],
  ["S-L01", "link-offer-in", { as: "owner", path: shortLink("nile-paws-clinic", OFFER_CODE), before: invitedInLanguage }],
  ["S-L01", "link-wrong-code-in", { as: "owner", path: shortLink("nile-paws-clinic", OFFER_CODE.slice(0, -2)) }],
  ["S-L01", "link-old-broken-in", { as: "owner", path: "/agreement/propose#" + "a".repeat(62) }],
  ["S-L01", "link-offer-arabic-name", { path: shortLink("عيادة-النيل", OFFER_CODE), before: invitedInLanguage }],
  ["S-L01", "link-offer-encoded-name", { path: shortLink("%D8%B9%D9%8A%D8%A7%D8%AF%D8%A9-%D8%A7%D9%84%D9%86%D9%8A%D9%84", OFFER_CODE), before: invitedInLanguage }],
  ["S-L01", "link-offer-stand-in-name", { path: shortLink("clinic-partnership", OFFER_CODE), before: invitedInLanguage }],
  ["S-L01", "link-signing-out", { path: shortLink("nile-paws-clinic", SIGNING_CODE) }],
  ["S-L01", "link-signing-in", { as: "signer", path: shortLink("nile-paws-clinic", SIGNING_CODE) }],
  ["S-L01", "link-signing-arabic-in", { as: "signer", path: shortLink("عيادة-النيل", SIGNING_CODE) }],
  ["S-B06", "commercial-proposal", { path: PROPOSAL, before: invitedInLanguage }],
  ["S-B06", "commercial-proposal-form", { path: PROPOSAL, before: invitedInLanguage, then: async (c) => { await c.page.click("[data-flow='terms-go']"); } }],
  ["S-B07", "agreement-verify", { path: SIGNING }],
  ["S-B08", "agreement-review", { as: "signer", path: SIGNING }],
  ["S-B08", "agreement-clinic", { as: "signer", path: SIGNING, then: signingStep(1) }],
  ["S-B08", "agreement-branches", { as: "signer", path: SIGNING, then: signingStep(2) }],
  ["S-B08", "agreement-services", { as: "signer", path: SIGNING, then: signingStep(3) }],
  ["S-B08", "agreement-sign", { as: "signer", path: SIGNING, then: signingStep(4) }],
  ["S-B10", "settings", { as: "owner", path: "/app/settings" }],
  ["S-B11", "clinic-profile", { as: "owner", path: "/app/clinic/profile" }],
  ["S-B11", "clinic-profile-about", { as: "owner", path: "/app/clinic/profile", then: tap("clinic_tab_about") }],
  ["S-B11", "clinic-profile-services", { as: "owner", path: "/app/clinic/profile", then: tap("clinic_services") }],
  ["S-B11", "clinic-profile-hours", { as: "owner", path: "/app/clinic/profile", then: tap("clinic_tab_hours") }],
  ["S-B12", "discounts", { as: "owner", path: "/app/clinic/discounts" }],
  ["S-B13", "export", { as: "owner", path: "/app/settings/export" }],
  ["S-B13", "export-prepared", { as: "owner", path: "/app/settings/export", then: tap("export_prepare") }],
  ["S-B14", "offboarding-export", { as: "grantOnly", path: "/data-export" }],
  ["S-B15", "diagnostics", { as: "owner", path: "/app/settings/diagnostics" }],
  ["S-B15", "diagnostics-inside", { as: "owner", path: "/app/settings/diagnostics", then: async (c) => {
    const at = new Date(Date.now() - 120000).toISOString();
    for (const [match, body] of [
      ["verify_diagnostics_access", true],
      ["get_sla_pipeline_health", { success: true, generated_at: at, pending_requests: { count: 3, oldest_age_minutes: 12, sla_breached_count: 1, sla_threshold_minutes: 10 }, unattended_24h: { detected: 2, notified: 2, resolved: 1 }, followup_nudges_24h: 4, auto_expired_24h: 1 }],
      ["get_workflow_health", { success: true, generated_at: at, jobs: [{ job_name: "expire-requests", last_run_at: at, last_success_at: at, runs_last_24h: 1440, successes_last_24h: 1440, errors_last_24h: 0 }, { job_name: "send-reminders", last_run_at: at, last_success_at: null, runs_last_24h: 24, successes_last_24h: 20, errors_last_24h: 4 }], notifications: [{ event_type: "appointment_requested", last_seen_at: at, sent_24h: 12 }] }],
    ]) await c.api.refuseWith({ match, status: 200, body, times: 50 });
    await c.type(c.t("diagnostics.password"), "test"); await c.tap(c.t("diagnostics.open")); await c.sleep(2500);
  } }],
  ["S-B10", "settings-open", { as: "owner", path: "/app/settings", then: async (c) => { for (const fold of ["details", "password", "agreements"]) await c.tap(c.t("settingsScreen." + fold + ".title")); } }],
  ["S-C01", "appointments-all", { as: "owner", before: freshRequest, path: "/app/appointments" }],
  ["S-C01", "appointments-today", { as: "owner", before: freshRequest, path: "/app/appointments?tab=today" }],
  ["S-C01", "appointments-upcoming", { as: "owner", before: freshRequest, path: "/app/appointments?tab=upcoming" }],
  ["S-C01", "appointments-requests", { as: "owner", before: freshRequest, path: "/app/appointments?tab=requests" }],
  ["S-C01", "appointments-follow-ups", { as: "owner", before: freshRequest, path: "/app/appointments?tab=follow-ups" }],
  ["S-C01", "appointments-review-dialog", { as: "owner", before: freshRequest, path: "/app/appointments?tab=requests", then: async (c) => { await c.tap(PETS.rex.name); } }],
  ["S-C01", "appointments-offer-time-dialog", { as: "owner", before: freshRequest, path: "/app/appointments?tab=requests", then: async (c) => { await c.tap(PETS.rex.name); await c.sleep(500); for (const key of ["desk.answer.offer", "desk.slot.tomorrow"]) await c.tap(c.t(key), { within: "[role=dialog]" }); } }],
  ["S-C01", "appointments-card-menu", { as: "owner", before: freshRequest, path: "/app/appointments", then: deskMenu }],
  ["S-C01", "appointments-preview-dialog", { as: "owner", before: freshRequest, path: "/app/appointments", then: fromDeskMenu("preview") }],
  ["S-C01", "appointments-propose-dialog", { as: "owner", before: freshRequest, path: "/app/appointments", then: async (c) => { await fromDeskMenu("move")(c); await c.tap(c.t("desk.slot.tomorrow")); } }],
  ["S-C01", "appointments-cancel-dialog", { as: "owner", before: freshRequest, path: "/app/appointments", then: fromDeskMenu("cancel") }],
  ["S-C01", "appointments-no-show-dialog", { as: "owner", path: "/app/appointments", before: busyDesk, then: tap("desk.act.noShow") }],
  ["S-C01", "appointments-picking", { as: "owner", before: freshRequest, path: "/app/appointments", then: tap("desk.bar.select", "desk.pick.all") }],
  ["S-C01", "appointments-archive-dialog", { as: "owner", before: freshRequest, path: "/app/appointments", then: tap("desk.bar.select", "desk.pick.all", "desk.act.archive") }],
  ["S-C01", "appointments-archived", { as: "owner", before: freshRequest, path: "/app/appointments", then: tap("desk.bar.archived") }],
  ["S-C01", "appointments-busy", { as: "owner", path: "/app/appointments", before: async (c) => { await busyDesk(c); await visit(c); } }],
  ["S-C01", "appointments-busy-dark", { as: "owner", path: "/app/appointments", before: async (c) => { await busyDesk(c); await visit(c); await dark(c); } }],
  ["S-C01", "appointments-busy-narrow", { as: "owner", path: "/app/appointments", before: busyDesk, then: narrow }],
  ["S-C01", "appointments-busy-requests", { as: "owner", path: "/app/appointments?tab=requests", before: busyDesk }],
  ["S-C01", "appointments-no-answer-given", { as: "owner", path: "/app/appointments?tab=follow-ups", before: busyDesk, then: tap("desk.followUps.declined") }],
  ["S-C01", "appointments-review-dark", { as: "owner", path: "/app/appointments?tab=requests", before: async (c) => { await freshRequest(c); await dark(c); }, then: async (c) => { await c.tap(PETS.rex.name); } }],
  ["S-C01", "appointments-rebook-dialog", { as: "owner", path: "/app/appointments?tab=follow-ups", before: busyDesk, then: tap("desk.followUps.cancelled", "desk.act.rebook") }],
  ["S-C01", "appointments-failed", { as: "owner", before: freshRequest, path: "/app/appointments", fault: { match: "rpc/get_clinic_appointments", status: 500, times: 99 }, wait: 9000 }],
  ["S-C02", "appointment-details", { as: "owner", path: "/app/appointments/ap1" }],
  ["S-C02", "appointment-photo", { as: "owner", path: "/app/appointments/ap3" }],
  ["S-C03", "appointment-edit", { as: "owner", path: "/app/appointments/ap3/edit" }],
  ["S-C04", "branch-appointments", { as: "manager", before: freshRequest, path: "/app/branch-appointments" }],
  ["S-D01", "pets", { as: "owner", path: "/app/pets" }],
  ["S-D02", "pet-visits", { as: "owner", path: PET }],
  ["S-D02", "pet-photo", { as: "owner", path: "/app/pets/" + PETS.luna.id }],
  ["S-D02", "pet-back-no-photo", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: withoutPhoto }],
  ["S-D02", "pet-medical", { as: "owner", path: PET + "?tab=medical" }],
  ["S-D02", "pet-vaccinations", { as: "owner", path: PET + "?tab=vaccinations", before: visit }],
  ["S-D02", "pet-medical-visit-open", { as: "owner", path: "/app/scan", then: async (c) => { await petFile(c); await press("patient.tabs.medical")(c); } }],
  ["S-D02", "pet-add-record-dialog", { as: "owner", path: "/app/scan", then: async (c) => { await checkIn(c); await press("checkIn.add_record")(c); } }],
  ["S-D02", "wizard-1-record", { as: "owner", path: "/app/scan", then: wizardTo("record") }],
  ["S-D02", "wizard-1-documents", { as: "owner", path: "/app/scan", then: wizardTo("documents") }],
  ["S-D02", "wizard-2-return-visit", { as: "owner", path: "/app/scan", then: wizardTo("followUp") }],
  ["S-D02", "wizard-3-check-out", { as: "owner", path: "/app/scan", then: wizardTo("checkout") }],
  ["S-D02", "pet-log-vaccination-dialog", { as: "owner", path: "/app/scan", then: async (c) => { await checkIn(c); await press("checkIn.log_vaccination")(c); await c.sleep(1200); await press("vaccines.log")(c); } }],
  ["S-D03", "scan-ready", { as: "owner", path: "/app/scan" }],
  ["S-D03", "scan-for-a-pet", { as: "owner", path: "/app/scan?mode=arrival&petId=" + PETS.mishmish.id }],
  ["S-D04", "scan-camera", { as: "owner", path: "/app/scan", camera: fakeCameraScript(), then: async (c) => { await c.tap(c.t("scanDesk.camera_open"), { within: "main" }); await c.sleep(900); } }],
  ["S-D05", "scan-not-verified", { as: "owner", path: "/app/scan", then: lookUp("FFFFFFFF") }],
  ["S-D06", "scan-found-appointment", { as: "owner", path: "/app/scan", then: lookUp(PETS.mishmish.code) }],
  ["S-D06", "scan-found-walk-in", { as: "owner", path: "/app/scan", then: lookUp(PETS.rex.code) }],
  ["S-D06", "scan-visit-open", { as: "owner", path: "/app/scan", before: visit, then: lookUp(PETS.mishmish.code) }],
  ["S-D06", "scan-checked-in", { as: "owner", path: "/app/scan", then: checkIn }],
  ["S-D07", "vaccinations-due", { as: "owner", path: "/app/vaccinations" }],
  ["S-D08", "branch-patients", { as: "manager", path: "/app/branch-appointments", wait: 4000, then: async (c) => { await c.tap(c.t("desk.branch.patients"), { within: "main" }); await c.sleep(700); } }],
  ["S-D07", "vaccinations-due-busy", { as: "owner", path: "/app/vaccinations", before: dueVaccines }],
  ["S-D01", "pets-dark", { as: "owner", path: "/app/pets", before: async (c) => { await visit(c); await dark(c); } }],
  ["S-D01", "pets-select", { as: "owner", path: "/app/pets?tab=past", then: press("patients.select", "patients.chooseAll") }],
  ["S-D02", "pet-visits-dark", { as: "owner", path: PET, before: async (c) => { await visit(c); await dark(c); } }],
  ["S-D02", "pet-dog", { as: "owner", path: "/app/pets/" + PETS.rex.id }],
  ["S-D02", "wizard-1-record-dark", { as: "owner", path: "/app/scan", before: dark, then: wizardTo("record") }],
  ["S-D06", "scan-found-dark", { as: "owner", path: "/app/scan", before: dark, then: lookUp(PETS.mishmish.code) }],
  ["S-E02", "dashboard", { as: "owner", path: "/app/dashboard", before: freshRequest }],
  ["S-E02", "dashboard-manager", { as: "manager", path: "/app/dashboard" }],
  ["S-E02", "dashboard-busy", { as: "owner", path: "/app/dashboard", before: async (c) => { await busyDesk(c); await visit(c); } }],
  ["S-E02", "dashboard-busy-dark", { as: "owner", path: "/app/dashboard", before: async (c) => { await busyDesk(c); await visit(c); await dark(c); } }],
  ["S-E02", "dashboard-busy-320", { as: "owner", path: "/app/dashboard", before: async (c) => { await busyDesk(c); await visit(c); }, then: narrow }],
  ["S-E02", "dashboard-820", { as: "owner", path: "/app/dashboard", before: async (c) => { await busyDesk(c); await visit(c); await dueVaccines(c); }, then: async (c) => { await c.page.viewport(820, 1180); await c.sleep(600); } }],
  ["S-E02", "dashboard-vaccines", { as: "owner", path: "/app/dashboard", before: dueVaccines }],
  ["S-E02", "dashboard-day-over", { as: "owner", path: "/app/dashboard", before: todayBecomes({ status: "completed" }) }],
  ["S-E02", "dashboard-day-free", { as: "owner", path: "/app/dashboard", before: todayBecomes({ status: "cancelled" }) }],
  ["S-E02", "loading-free-day", { as: "owner", path: "/app/dashboard", before: slowDay(todayBecomes({ status: "cancelled" })), early: true }],
  ["S-E02", "loading-free-day-dark", { as: "owner", path: "/app/dashboard", before: async (c) => { await dark(c); await slowDay(todayBecomes({ status: "cancelled" }))(c); }, early: true }],
  ["S-E02", "loading-busy-day", { as: "owner", path: "/app/dashboard", before: slowDay(busyDesk), early: true }],
  ["S-E02", "loading-busy-day-dark", { as: "owner", path: "/app/dashboard", before: async (c) => { await dark(c); await slowDay(busyDesk)(c); }, early: true }],
  ["S-D02", "pet-pages-closed", { as: "owner", path: "/app/pets/" + PETS.luna.id, fault: { match: "rpc/get_pet_", status: 403, times: 99 }, wait: 4000 }],
  ["S-D01", "scan-found-contact-after-check-in", { as: "owner", path: "/app/scan", before: contactLater, then: lookUp(PETS.mishmish.code) }],
  ["S-C01", "appointments-return-visits", { as: "owner", path: "/app/appointments?tab=follow-ups", before: busyDesk }],
  ["S-E02", "loading-first-opening", { as: "owner", path: "/app/dashboard", fault: { match: "rpc/get_clinic_", delayMs: 30000, times: 9 }, early: true }],
  ["S-E02", "loading-first-opening-dark", { as: "owner", path: "/app/dashboard", before: dark, fault: { match: "rpc/get_clinic_", delayMs: 30000, times: 9 }, early: true }],
  ["S-D01", "pets-not-here-yet", { as: "owner", path: "/app/pets", before: cameOrNot, then: tap("patients.tabs.awaited") }],
  ["S-D02", "pet-not-been-here", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: cameOrNot }],
  ["S-D01", "null-never-came", { as: "owner", path: "/app/pets", before: nullOwner, then: tap("patients.tabs.awaited") }],
  ["S-D01", "null-went-home", { as: "owner", path: "/app/pets", before: nullOwner, then: tap("patients.tabs.past") }],
  ["S-D02", "null-file-never-came", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: nullOwner, fault: closedFile, wait: 4000 }],
  ["S-D02", "null-file-went-home", { as: "owner", path: "/app/pets/" + PETS.rex.id, before: nullOwner, fault: closedFile, wait: 4000 }],
  ["S-D02", "null-file-never-came-dark", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: async (c) => { await dark(c); await nullOwner(c); }, fault: closedFile, wait: 4000 }],
  ["S-D02", "null-vaccines-never-came", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: nullOwner, fault: closedFile, wait: 4000, then: tap("patient.tabs.vaccinations") }],
  ["S-D02", "null-checkin-never-came", { as: "owner", path: "/app/pets/" + PETS.luna.id, before: nullOwner, fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D02", "null-vaccines-went-home", { as: "owner", path: "/app/pets/" + PETS.rex.id, before: nullOwner, fault: closedFile, wait: 4000, then: tap("patient.tabs.vaccinations") }],
  ["S-D02", "null-checkin-went-home", { as: "owner", path: "/app/pets/" + PETS.rex.id, before: nullOwner, fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-H01", "head-late-before-the-day", { as: "owner", path: "/app/dashboard", before: todayBecomes({ appointment_time: "00:05:00" }), fault: { match: "rpc/get_clinic_", delayMs: 30000, times: 9 }, early: true }],
  ["S-H01", "head-late-after-the-day", { as: "owner", path: "/app/dashboard", before: todayBecomes({ appointment_time: "00:05:00" }) }],
  ["S-D01", "scan-from-file-dog", { as: "owner", path: "/app/pets/" + PETS.rex.id, fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-dog", { as: "owner", path: "/app/appointments", before: inTurn(onlyToday("ap2")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-dog", { as: "owner", path: "/app/dashboard", before: inTurn(onlyToday("ap2")), then: tap("dashboard.here") }],
  ["S-D01", "scan-from-file-cat", { as: "owner", path: "/app/pets/" + PETS.mishmish.id, fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-cat", { as: "owner", path: "/app/appointments", before: inTurn(onlyToday("ap1")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-cat", { as: "owner", path: "/app/dashboard", before: inTurn(onlyToday("ap1")), then: tap("dashboard.here") }],
  ["S-D01", "scan-from-file-bird", { as: "owner", path: "/app/pets/" + PETS.mishmish.id, before: inTurn(kindOf(PETS.mishmish.id, "bird")), fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-bird", { as: "owner", path: "/app/appointments", before: inTurn(kindOf(PETS.mishmish.id, "bird"), onlyToday("ap1")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-bird", { as: "owner", path: "/app/dashboard", before: inTurn(kindOf(PETS.mishmish.id, "bird"), onlyToday("ap1")), then: tap("dashboard.here") }],
  ["S-D01", "scan-from-file-dog-dark", { as: "owner", path: "/app/pets/" + PETS.rex.id, before: inTurn(dark), fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-dog-dark", { as: "owner", path: "/app/appointments", before: inTurn(dark, onlyToday("ap2")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-dog-dark", { as: "owner", path: "/app/dashboard", before: inTurn(dark, onlyToday("ap2")), then: tap("dashboard.here") }],
  ["S-D01", "scan-from-file-cat-dark", { as: "owner", path: "/app/pets/" + PETS.mishmish.id, before: inTurn(dark), fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-cat-dark", { as: "owner", path: "/app/appointments", before: inTurn(dark, onlyToday("ap1")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-cat-dark", { as: "owner", path: "/app/dashboard", before: inTurn(dark, onlyToday("ap1")), then: tap("dashboard.here") }],
  ["S-D01", "scan-from-file-bird-dark", { as: "owner", path: "/app/pets/" + PETS.mishmish.id, before: inTurn(dark, kindOf(PETS.mishmish.id, "bird")), fault: closedFile, wait: 4000, then: tap("reads.checkIn") }],
  ["S-D01", "scan-from-appointments-bird-dark", { as: "owner", path: "/app/appointments", before: inTurn(dark, kindOf(PETS.mishmish.id, "bird"), onlyToday("ap1")), then: tap("desk.act.checkIn") }],
  ["S-D01", "scan-from-dashboard-bird-dark", { as: "owner", path: "/app/dashboard", before: inTurn(dark, kindOf(PETS.mishmish.id, "bird"), onlyToday("ap1")), then: tap("dashboard.here") }],
  ["S-E02", "dashboard-inside-late-requests", { as: "owner", path: "/app/dashboard", before: async (c) => { await c.api.rpc("start_clinic_visit", { p_pet_id: PETS.luna.id, p_owner_id: PETS.luna.ownerId, p_clinic_id: DESK }); } }],
  ["S-E02", "dashboard-only-late", { as: "owner", path: "/app/dashboard", before: todayBecomes({ appointment_time: "00:05:00" }) }],
  ["S-E02", "dashboard-two-at-once", { as: "owner", path: "/app/dashboard", before: todayBecomes({ appointment_time: "23:30:00" }) }],
  ["S-E02", "dashboard-failed", { as: "owner", path: "/app/dashboard", fault: { match: "rpc/get_clinic_", status: 500, times: 99 }, wait: 9000 }],
  ["S-E03", "activity", { as: "owner", path: "/app/activity" }],
  ["S-E03", "activity-dark", { as: "owner", path: "/app/activity", before: dark }],
  ["S-E03", "activity-detail", { as: "owner", path: "/app/activity", then: async (c) => { await c.page.click(".dk-diary button"); } }],
  ["S-E03", "activity-clear", { as: "owner", path: "/app/activity", then: tap("activity.clear") }],
  ["S-E04", "staff", { as: "owner", path: "/app/staff" }],
  ["S-E04", "staff-row-menu", { as: "owner", path: "/app/staff", then: staffMenu }],
  ["S-E04", "staff-change-role-dialog", { as: "owner", path: "/app/staff", then: async (c) => { await staffMenu(c); await c.tap(c.t("team.changeRole")); } }],
  ["S-E04", "staff-remove-dialog", { as: "owner", path: "/app/staff", then: async (c) => { await staffMenu(c); await c.tap(c.t("team.remove")); } }],
  ["S-E05", "staff-owner-only", { as: "recep", path: "/app/staff" }],
  ["S-E06", "invite-staff", { as: "owner", path: "/app/staff/invite" }],
  ["S-E07", "staff-member", { as: "owner", path: "/app/staff/u2" }],
  ["S-E08", "managed-staff", { as: "manager", path: "/app/staff/managed" }],
  ["S-E08", "managed-staff-open", { as: "manager", path: "/app/staff/managed", then: async (c) => { await staffMenu(c); await c.tap(c.t("team.do_suspend")); } }],
  ["S-B10", "settings-branches", { as: "owner", path: "/app/settings", then: async (c) => { await c.tap(c.t("settingsScreen.branches.title")); } }],
  ["S-E09", "accept-invitation", { as: "invited", path: "/get-started" }],
  ["S-E10", "support", { as: "owner", path: "/app/support" }],
  ["S-E10", "support-new-ticket", { as: "owner", path: "/app/support", then: async (c) => { if (!(await c.page.eval("!!document.body.innerText.includes(" + JSON.stringify(c.t("support.subject")) + ")"))) await c.tap(c.t("support.write")); } }],
  ["S-E10", "support-talk", { as: "owner", path: "/app/support", then: async (c) => { await c.page.click(".dk-question, .sp-ticket"); await c.sleep(1000); await c.type(c.t("support.reply"), c.lang === "ar" ? "لا يظهر زر الدعوة عند موظف الاستقبال." : "The front desk does not see the invite key."); await c.press(c.t("support.send")); await c.sleep(1500); } }],
];

export const NOT_REACHED = {
  "S-A05": "paper owner link: the fake issues none", "S-A14": "too short to photograph", "S-A18": "needs a crash", "S-A19": "needs a failed start",
  "S-B09": "after signing", "S-D09": "needs a stored document", "S-E01": "the frame is on every /app picture", "S-E11": "same screen as S-A09",
};

export const LANE_IDS = {
  "shots/clinic/ui-people": ["S-A13", "S-B10", "S-B15", "S-E04", "S-E05", "S-E06", "S-E07", "S-E08", "S-E10"],
  "shots/clinic/ui-home": ["S-E02", "S-E03"],
  "shots/clinic/frame": ["S-A11", "S-A13", "S-B10", "S-C01", "S-D01", "S-D03", "S-E02", "S-E04", "S-E10"],
  "shots/clinic/ui-visit": ["S-D01", "S-D02", "S-D03", "S-D04", "S-D05", "S-D06", "S-D07", "S-D08"],
  "shots/clinic/ui-appointments": ["S-C01", "S-C02", "S-C03", "S-C04"],
  "shots/clinic/ui-auth": ["S-A01", "S-A02", "S-A03", "S-A04", "S-A06", "S-A07", "S-A08", "S-A09", "S-A10", "S-A15", "S-A16", "S-A17", "S-B01", "S-B02", "S-B03", "S-B04", "S-B05", "S-E08"],
};

export const LAYOUTS = { en: 1440, ar: 390 };