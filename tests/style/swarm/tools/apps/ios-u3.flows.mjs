import { wrapFlow } from "../suite/flows/wrap.mjs";

const DINA = "11111111-1111-4111-8111-111111111111";
const APPOINTMENT = "b1";
const APPOINTMENTS_READ = "/rest/v1/rpc/get_user_appointments";
const ANSWER_COUNTER = "/rest/v1/rpc/respond_to_counter_proposal";
const REASON = "Dummy reason for the lock screen";
const HELD_PET = "Mishmish";

const pad = (n) => String(n).padStart(2, "0");
const dayFromNow = (n) => {
  const d = new Date(Date.now() + n * 86400000);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};

const row = (over) => ({
  id: APPOINTMENT, pet_id: "a1111111-1111-4111-8111-111111111111", clinic_id: "c1111111-1111-4111-8111-111111111111", user_id: DINA,
  appointment_date: dayFromNow(3), appointment_time: "11:30:00", service_type: "Checkup", notes: null, status: "confirmed",
  clinic_name: "Nile Paws Clinic", pet_name: HELD_PET, pet_species: "cat", owner_name: "Dina Sample",
  responded_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...over,
});

const fakeRealtime = () => `(() => {
  if (window.__u3push) return;
  const Real = window.WebSocket;
  const open = [];
  class Fake {
    constructor(url, protocols) {
      if (!String(url).includes("/realtime/")) return new Real(url, protocols);
      this.url = String(url); this.readyState = 0; this.bufferedAmount = 0; this.protocol = ""; this.extensions = ""; this.binaryType = "arraybuffer";
      this.topics = new Map();
      open.push(this);
      setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen({ type: "open" }); }, 0);
    }
    say(frame) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(frame) }), 0); }
    send(text) {
      if (typeof text !== "string") return;
      const [joinRef, ref, topic, event, payload] = JSON.parse(text);
      let response = {};
      if (event === "phx_join") {
        const asked = (payload.config && payload.config.postgres_changes) || [];
        const bound = asked.map((filter, i) => ({ ...filter, id: i + 1 }));
        this.topics.set(topic, { joinRef, bound });
        response = { postgres_changes: bound };
      }
      this.say([joinRef, ref, topic, "phx_reply", { status: "ok", response }]);
    }
    close() { this.readyState = 3; if (this.onclose) this.onclose({ code: 1000, reason: "" }); }
    addEventListener() {}
    removeEventListener() {}
  }
  Object.assign(Fake, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.WebSocket = Fake;
  window.__u3joined = (table) => open.some((s) => [...s.topics.values()].some((t) => t.bound.some((b) => b.table === table)));
  window.__u3push = (table, type, record, old) => {
    let sent = 0;
    for (const socket of open) for (const [topic, { joinRef, bound }] of socket.topics) {
      const ids = bound.filter((b) => b.table === table).map((b) => b.id);
      if (!ids.length) continue;
      socket.say([joinRef, null, topic, "postgres_changes", { ids, data: { type, schema: "client_app", table, commit_timestamp: new Date().toISOString(), columns: [], record, old_record: old, errors: null } }]);
      sent++;
    }
    return sent;
  };
})()`;

const desktopSafariHasNoInitScript = () => String(process.argv[process.argv.indexOf("--tag-lane") + 1] ?? "").startsWith("safari-")
  ? Object.fromEntries(["listening", "ABORT"].map((id) => [id, { match: "did not subscribe to appointment changes", why: "Over safaridriver a script cannot run before the app, so the fake live connection is never in place. The same flow runs in the iPhone app and Mobile Safari." }]))
  : undefined;

async function listening(c) {
  await c.page.init(fakeRealtime());
  await c.open("/owner");
  c.need("listening", await c.waitFor("!!window.__u3joined && window.__u3joined('appointments')", 15000), "the app did not subscribe to appointment changes");
}

const push = (c, now, before) => c.page.eval("window.__u3push('appointments', 'UPDATE', " + JSON.stringify(now) + ", " + JSON.stringify(before) + ")");

const tapInDialog = (c, label) => c.tap(label, { within: "[role=alertdialog], [role=dialog]" });

const dialogText = (c) => c.page.eval("[...document.querySelectorAll('[role=alertdialog], [role=dialog]')].map((d) => d.innerText).join(' | ')");

const lockScreen = {
  id: "N1", title: "a suspended account sees the lock screen and none of its data, and gets back in when lifted", persona: "dina", lane: "int",
  mutations: { "reason-lost": { answers: [{ match: "/rest/v1/account_actions", method: "GET", status: 200, body: [] }] } },
  async run(c) {
    await c.seed("account_actions", [{ id: "u3-act", user_id: DINA, action: "suspend", reason: REASON, support_request_id: null, created_at: new Date().toISOString() }]);
    await c.open("/owner/pets");
    c.need("her-data-first", await c.waitText(HELD_PET), "her pet was not on screen before the suspension");
    await c.patch("profiles?id=eq." + DINA, { status: "suspended" });
    await c.open("/owner/pets");
    c.need("lock-shown", await c.waitText(c.t("account_suspended_title"), 20000), "no lock screen: at " + await c.path() + ": " + (await c.text()).slice(0, 200));
    c.check("reason-shown", await c.waitText(REASON, 8000), "the reason is not on the lock screen: " + (await c.text()).slice(0, 200));
    c.check("data-gone", !(await c.hasText(HELD_PET)), "her pet's name is still on the screen");
    await c.tap(c.t("try_again"));
    c.check("still-locked", await c.waitText(c.t("account_still_restricted"), 15000), "Try again on a locked account did not say so: " + (await c.text()).slice(0, 200));
    await c.patch("profiles?id=eq." + DINA, { status: "active" });
    await c.tap(c.t("try_again"));
    c.check("back-in", await c.waitGone(c.t("account_suspended_title"), 20000), "the lock screen stayed after the suspension was lifted");
  },
};

const bannedAtSignIn = {
  id: "N2", title: "a banned account meets the lock screen at sign-in", persona: null, lane: "int",
  allowConsole: ["user_banned", "User is banned", "400"],
  allowFailed: ["/auth/v1/token"],
  mutations: { "not-banned": { answers: [{ match: "/auth/v1/token", method: "POST", status: 400, body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" } }] } },
  async run(c) {
    await c.open("/auth/login");
    c.need("sign-in-screen", await c.waitText(c.t("sign_in_button")), "no sign-in screen at " + await c.path());
    await c.answer("/auth/v1/token", { method: "POST", status: 400, body: { code: 400, error_code: "user_banned", msg: "User is banned" } });
    await c.applyMutation();
    await c.fill("email", "banned.owner@example.invalid");
    await c.fill("password", "not-a-real-password-1");
    await c.tap(c.t("sign_in_button"), { within: "form" });
    c.check("lock-shown", await c.waitText(c.t("account_suspended_title"), 20000), "no lock screen at " + await c.path() + ": " + (await c.text()).slice(0, 200));
  },
};

const unansweredRequest = {
  id: "N3", title: "a request the clinic never answered says so and offers to ask again", persona: "dina", lane: "w6",
  mutations: { "told-as-plain-cancel": { answers: [{ match: APPOINTMENTS_READ, method: "POST", status: 200, body: [row({ status: "cancelled" })] }] } },
  async run(c) {
    await c.patch("appointments?id=eq." + APPOINTMENT, { status: "auto_cancelled" });
    await c.open("/owner/appointments?focus=" + APPOINTMENT);
    c.check("says-why", await c.waitText(c.t("request_unanswered"), 15000), "the card does not say the clinic did not answer: " + (await c.text()).slice(0, 300));
    c.need("key-offered", await c.waitText(c.t("ask_again"), 5000), "no key to ask again: " + (await c.text()).slice(0, 300));
    await c.tap(c.t("ask_again"));
    c.check("key-opens-booking", await c.waitFor("!!document.querySelector('[role=dialog]')", 10000), "the key opened nothing");
  },
};

const messageKey = {
  id: "N4", title: "the message of a lapsed request carries a key that opens that appointment", persona: "dina", lane: "w6", expectFail: desktopSafariHasNoInitScript(),
  mutations: { "plain-cancel-pushed": { pushed: "cancelled" } },
  async run(c) {
    await listening(c);
    const pushed = process.env.S2_MUTATE?.includes("N4=plain-cancel-pushed") ? "cancelled" : "auto_cancelled";
    await c.patch("appointments?id=eq." + APPOINTMENT, { status: pushed });
    c.need("pushed", (await push(c, row({ status: pushed }), row({ status: "pending" }))) === 1, "the change reached no subscription");
    c.need("message-shown", await c.waitText(pushed === "auto_cancelled" ? c.t("request_unanswered") : c.t("appointment_cancelled"), 8000), "no message: " + (await c.text()).slice(0, 300));
    c.need("key-on-message", await c.page.eval("[...document.querySelectorAll('[data-sonner-toast] button')].some((b) => b.textContent.trim() === " + JSON.stringify(c.t("ask_again")) + ")"), "the message has no key");
    await c.tap(c.t("ask_again"), { within: "[data-sonner-toast]" });
    c.check("key-leads-there", await c.waitPath("/owner/appointments", 10000) && await c.waitText(c.t("request_unanswered"), 10000), "the key did not open the appointment: at " + await c.path());
  },
};

const declineOffer = {
  id: "N5", title: "declining the time a clinic suggested says what becomes of the first one", persona: "dina", lane: "w6",
  mutations: { "already-handled": { answers: [{ match: ANSWER_COUNTER, method: "POST", status: 200, body: { success: false, code: "ALREADY_HANDLED" } }] } },
  async run(c) {
    await c.patch("appointments?id=eq." + APPOINTMENT, { status: "counter_proposed", proposed_by: "22222222-2222-4222-8222-222222222222", proposed_date: dayFromNow(5), proposed_time: "16:00:00", pre_proposal_status: "approved" });
    await c.answer(ANSWER_COUNTER, { method: "POST", status: 200, body: { success: true } });
    await c.applyMutation();
    await c.open("/owner/appointments");
    c.need("offer-shown", await c.waitText(c.t("counter_proposed_decline"), 15000), "no suggested time on the card: " + (await c.text()).slice(0, 300));
    await c.tap(c.t("counter_proposed_decline"));
    c.need("asks-first", await c.waitText(c.t("counter_proposed_decline_confirm_title"), 8000), "no question before declining");
    const kept = c.t("first_time_stays", { date: "", time: "" }).split(/\s+/).slice(0, 2).join(" ");
    const said = await dialogText(c);
    c.check("says-first-stays", said.includes(kept), "the question does not say the first time stays (wanted '" + kept + "'): " + said.slice(0, 300));
    await tapInDialog(c, c.t("counter_proposed_decline"));
    c.check("told", await c.waitText(c.t("counter_proposed_declined_toast"), 8000), "no confirmation of the refusal: " + (await c.text()).slice(0, 300));
    const sent = await c.calls(ANSWER_COUNTER, "POST");
    c.check("sent-decline", sent.length === 1 && sent[0].json?.p_action === "decline" && sent[0].json?.p_request_id === APPOINTMENT, "respond_to_counter_proposal: " + JSON.stringify(sent.map((s) => s.json)));
  },
};

const clinicDeclinedNewTime = {
  id: "N6", title: "the clinic's refusal of her new time is told as that, the appointment kept", persona: "dina", lane: "w6", expectFail: desktopSafariHasNoInitScript(),
  mutations: { "offer-was-the-clinics": {} },
  async run(c) {
    await listening(c);
    const by = process.env.S2_MUTATE?.includes("N6=offer-was-the-clinics") ? "22222222-2222-4222-8222-222222222222" : DINA;
    c.need("pushed", (await push(c, row({ status: "approved" }), row({ status: "counter_proposed", proposed_by: by }))) === 1, "the change reached no subscription");
    c.check("told", await c.waitText(c.t("reschedule_declined_by_clinic_toast"), 8000), "the refusal was not told: " + (await c.text()).slice(0, 300));
  },
};

const staleLink = {
  id: "N7", title: "a link to an appointment opens it though the saved list is older than the server", persona: "dina", lane: "w6",
  mutations: { "server-did-not-change": {} },
  async run(c) {
    await c.patch("appointments?id=eq." + APPOINTMENT, { status: "cancelled" });
    await c.open("/owner/appointments?focus=" + APPOINTMENT);
    c.need("saved-as-cancelled", await c.waitText(c.t("appointment_status_cancelled"), 15000), "the cancelled card was not shown first: " + (await c.text()).slice(0, 300));
    await c.sleep(3000);
    if (!process.env.S2_MUTATE?.includes("N7=server-did-not-change")) await c.patch("appointments?id=eq." + APPOINTMENT, { status: "confirmed" });
    await c.open("/owner/appointments?focus=" + APPOINTMENT);
    await c.sleep(4000);
    c.check("opened-where-it-is", await c.waitText(c.t("reschedule_appointment"), 8000), "the confirmed appointment is not on screen: " + (await c.text()).slice(0, 300));
  },
};

const CLINIC = "c1111111-1111-4111-8111-111111111111";
const OPENINGS = [
  { id: "till-midnight", hours: "9:00 AM - 12:00 AM", slot: "23:00" },
  { id: "past-midnight", hours: "6:00 PM - 2:00 AM", slot: "01:00" },
  { id: "all-day", hours: "12:00 AM - 12:00 AM", slot: "03:00" },
];

const everyDay = (hours) => JSON.stringify(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, hours })));

const bookableDay = () => {
  const now = new Date();
  for (let ahead = 2; ; ahead++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
    if (day.getMonth() === now.getMonth() || ahead > 6) return day;
  }
};

const slotButton = (slot) => "[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim().startsWith('" + slot + "') && !b.disabled)";

async function forgetSavedData(c) {
  if (typeof c.page.send === "function") {
    await c.page.goto(c.site + "/robots.txt");
    await c.page.send("Storage.clearDataForOrigin", { origin: c.site, storageTypes: "indexeddb,service_workers,cache_storage" });
    return;
  }
  await c.page.eval("indexedDB.databases ? indexedDB.databases().then((all) => { all.forEach((d) => indexedDB.deleteDatabase(d.name)); return all.length; }) : 0");
}

const lateHours = {
  id: "N8", title: "a clinic open till midnight, past it, or all day can be booked at its late hours", persona: "dina", lane: "w6", limitSec: 240,
  allowFailed: ["/rest/v1/rpc/book_appointment"],
  mutations: { "closes-early": {}, "all-day-closes-early": {} },
  async run(c) {
    const day = bookableDay();
    for (const opening of OPENINGS) {
      const early = process.env.S2_MUTATE?.includes("N8=closes-early") || (opening.id === "all-day" && process.env.S2_MUTATE?.includes("N8=all-day-closes-early"));
      const hours = early ? "9:00 AM - 5:00 PM" : opening.hours;
      await c.patch("clinics?id=eq." + CLINIC, { working_hours: everyDay(hours) });
      await c.clearCalls();
      await forgetSavedData(c);
      await c.open("/owner/network/" + CLINIC);
      await c.waitText(c.t("book_appointment"));
      await c.tap(c.t("book_appointment"));
      c.need(opening.id + "-dialog", await c.waitText(c.t("select_service")), "the booking dialog did not open");
      await c.tap(HELD_PET, { within: "[role=dialog]" });
      await c.tap(c.t("service_checkup"), { within: "[role=dialog]" });
      await c.tap(c.t("continue_button"), { within: "[role=dialog]" });
      c.need(opening.id + "-calendar", await c.waitFor("!![...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === '" + day.getDate() + "' && !b.disabled)"), "no bookable day " + day.getDate());
      await c.tap(String(day.getDate()), { within: "[role=dialog]" });
      c.need(opening.id + "-slot", await c.waitText(c.t("select_time")) && await c.waitFor("!!" + slotButton(opening.slot)), "open " + hours + " and no " + opening.slot + " to take: " + (await dialogText(c)).slice(-200));
      await c.tap(opening.slot, { within: "[role=dialog]" });
      await c.tap(c.t("continue_button"), { within: "[role=dialog]" });
      await c.tap(c.t("confirm_booking"), { within: "[role=dialog]" });
      c.check(opening.id + "-closes", await c.waitFor("!document.querySelector('[role=dialog]')", 15000), "the dialog stayed open after Confirm");
      const sent = await c.calls("/rest/v1/rpc/book_appointment", "POST");
      c.check(opening.id + "-sent", sent.length === 1 && String(sent[0].json?.p_appointment_time).startsWith(opening.slot), "book_appointment: " + JSON.stringify(sent.map((s) => s.json?.p_appointment_time)));
    }
  },
};

export const newFlows = [lockScreen, bannedAtSignIn, unansweredRequest, messageKey, declineOffer, clinicDeclinedNewTime, staleLink, lateHours].map((def) => wrapFlow(def, { appDir: "aleef-user-app" }));
