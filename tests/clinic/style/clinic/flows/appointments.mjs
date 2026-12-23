import { CLINIC, DIALOG, PETS, bookFollowUp, clinicFlow, inDays, openVisit } from "./kit.mjs";

const row = async (c, table, id) => (await c.state(table)).find((entry) => entry.id === id);

const deskMenu = async (c, word) => {
  await c.press(c.t("desk.act.change"));
  await c.sleep(500);
  await c.act("desk.act." + word);
};

async function chooseTime(c, quick = "tomorrow") {
  await c.act("desk.slot." + quick, (await c.page.eval("!!document.querySelector('[role=dialog]')")) ? { within: DIALOG } : {});
  await c.sleep(800);
  await c.page.eval("(() => { const group = [...document.querySelectorAll('.dk-hours, [role=group][aria-labelledby$=\"-time\"]')].pop(); const free = [...(group?.querySelectorAll('button, [role=radio]') ?? [])].find((b) => !b.disabled && b.getAttribute('aria-checked') !== 'true' && b.getAttribute('aria-pressed') !== 'true'); free?.click(); return !!free; })()");
  await c.sleep(500);
}

export const k04 = clinicFlow({
  id: "K4", title: "step", lane: "c3", as: "owner", limitSec: 260,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/create_clinic_appointment", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/scan");
    await c.lookUp(PETS.mishmish);
    await c.startVisit();
    c.need("s1", await c.sleepUntil(async () => (await c.state("pet_clinic_sessions")).length === 1), "");
    await c.open("/app/pets/" + PETS.mishmish.id);
    await c.plant();
    await c.act("visitCare.complete");
    await c.type(c.t("visitCare.diagnosis"), "Flow check (dummy)");
    await c.act("visitCare.save_record");
    c.need("s2", await c.sleepUntil(async () => (await c.calls("add_pet_medical_record")).length === 1), "");
    await c.sleep(1200);
    await c.act("visitCare.next");
    await chooseTime(c, "1week");
    await c.act("visitCare.follow_up_book");
    c.check("s3", await c.sleepUntil(async () => (await c.calls("create_clinic_appointment")).length === 1, 8000), "");
    await c.sleep(1500);
    await c.act("visitCare.back");
    await c.sleep(800);
    await c.act("visitCare.next").catch(() => {});
    await c.sleep(1500);
    const calls = await c.calls("create_clinic_appointment");
    c.check("s4", calls.length === 1, "");
    await c.act("visitCare.check_out");
    c.check("s5", await c.sleepUntil(async () => (await c.calls("complete_visit")).length === 1), "");
  },
});

export const k05 = clinicFlow({
  id: "K5", title: "step", lane: "c3", as: "owner", limitSec: 180,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/start_clinic_visit", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/scan");
    await c.lookUp(PETS.mishmish);
    await c.plant();
    await c.act("checkIn.other_visit");
    await c.sleep(600);
    await c.tap(c.t("scan.reasons.grooming"), { any: true });
    await c.act("checkIn.start");
    c.check("s6", await c.sleepUntil(async () => (await c.state("pet_clinic_sessions")).length === 1, 8000), "");
    const sent = (await c.calls("start_clinic_visit")).at(-1)?.args ?? {};
    c.check("s7", !sent.p_appointment_id, "");
    c.check("s8", /groom/i.test(String(sent.p_visit_reason)), "");
  },
});

export const k06 = clinicFlow({
  id: "K6", title: "step", lane: "c2", as: "owner",
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/update_clinic_appointment", status: 500, times: 10 }) },
  async run(c) {
    const id = await bookFollowUp(c);
    await c.plant();
    await c.open("/app/appointments/" + id + "/edit");
    await c.sleep(2000);
    await c.type(c.t("desk.edit.notes"), "Only the note changed");
    await c.act("desk.act.save");
    c.check("s9", await c.sleepUntil(async () => (await row(c, "_appts", id)).notes === "Only the note changed", 8000), "");
    const after = await row(c, "_appts", id);
    c.check("s10", after.owner_confirmation_status === "confirmed", "");
  },
});

export const k07 = clinicFlow({
  id: "K7", title: "step", lane: "c2", as: "owner", limitSec: 200,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/update_clinic_appointment", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/appointments");
    c.need("s11", await c.waitText(PETS.mishmish.name), "");
    await deskMenu(c, "move");
    await chooseTime(c);
    await c.inDialog("desk.move.send");
    c.check("s12", await c.sleepUntil(async () => (await c.calls("clinic_propose_reschedule")).length === 1, 8000), "");
    await c.plant();
    await c.open("/app/appointments");
    await c.waitText(PETS.rex.name);
    await deskMenu(c, "cancel");
    await c.inDialog("desk.act.cancel");
    c.check("s13", await c.sleepUntil(async () => (await c.state("_appts")).some((entry) => entry.status === "cancelled"), 8000), "");
  },
});

export const k08 = clinicFlow({
  id: "K8", title: "step", lane: "c2", as: "owner",
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/bulk_archive_clinic_appointments", status: 500, times: 10 }) },
  async run(c) {
    const [done] = (await c.state("_appts")).filter((entry) => entry.id === "ap4");
    await c.seed("_appts", [{ ...done, id: "ap-off", appointment_date: inDays(-6), status: "cancelled" }]);
    await c.plant();
    await c.open("/app/appointments");
    c.need("s14", await c.waitText(PETS.mishmish.name), "");
    await c.act("desk.bar.select");
    await c.act("desk.pick.all");
    await c.act("desk.act.archive");
    await c.sleep(800);
    await c.inDialog("desk.act.archive");
    await c.sleep(2500);
    const archived = (await c.state("_appts")).filter((entry) => entry.archived_at);
    c.check("s15", archived.length >= 1, "");
    const open = archived.filter((entry) => !["completed", "cancelled", "no-show"].includes(entry.status));
    c.check("s16", open.length === 0, "");
  },
});

const request = (id, date, time) => ({ id, clinic_id: CLINIC, pet_id: PETS.rex.id, pet_name: PETS.rex.name, pet_species: "dog", pet_breed: "German Shepherd", owner_id: PETS.rex.ownerId, owner_name: PETS.rex.owner, owner_phone: "01222222222", service_type: "Checkup", preferred_date: date, preferred_time_slot: time, notes: null, status: "pending", proposed_date: null, proposed_time: null, proposed_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), subscription_active: true });

const card = (c, choice) => c.t("desk.answer." + choice) + ": " + PETS.rex.name;

async function requestsTab(c, step) {
  await c.open("/app/appointments?tab=requests");
  c.need("s17-" + step, await c.waitText(PETS.rex.name), "");
  await c.sleep(2000);
}

const twice = (c, label) => c.page.eval("(() => { const button = [...document.querySelectorAll('button')].filter((b) => !b.disabled && b.getAttribute('aria-label') === " + JSON.stringify(label) + ").pop(); if (!button) return false; button.click(); button.click(); return true; })()");

async function openChoice(c, choice) {
  await requestsTab(c, choice);
  await c.press(card(c, choice));
  c.need("s18-" + choice, await c.waitFor("!!document.querySelector('[role=dialog], [role=alertdialog]')", 8000), "");
  await c.sleep(600);
}

const pressSendTwice = (c, key) => c.page.eval("(() => { const wanted = new RegExp(" + JSON.stringify(c.like(key).source) + "); const button = [...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].filter((b) => !b.disabled && wanted.test(b.innerText)).pop(); if (!button) return false; button.click(); button.click(); return true; })()");

export const k09 = clinicFlow({
  id: "K9", title: "step", lane: "c2", as: "owner", limitSec: 260,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/respond_to_appointment_request", status: 500, times: 10 }) },
  async run(c) {
    await c.patch("_requests?id=eq.rq1", { created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    await c.plant();
    await requestsTab(c, "accept");
    c.need("s19", await twice(c, card(c, "accept")), "");
    await c.sleep(2500);
    c.check("s20", (await row(c, "_requests", "rq1")).status === "confirmed", "");
    c.check("s21", (await c.calls("respond_to_appointment_request")).length === 1, "");

    await c.clearFake();
    await c.seed("_requests", [request("rq2", inDays(5), "09:00:00")]);
    await openChoice(c, "decline");
    c.need("s22", await pressSendTwice(c, "desk.answer.send.reject"), "");
    await c.sleep(2000);
    c.check("s23", (await row(c, "_requests", "rq2")).status === "rejected", "");

    await c.seed("_requests", [request("rq3", inDays(6), "09:30:00")]);
    await openChoice(c, "offer");
    await chooseTime(c);
    c.need("s24", await pressSendTwice(c, "desk.answer.send.suggest"), "");
    await c.sleep(2000);
    c.check("s25", (await row(c, "_requests", "rq3")).status === "counter_proposed", "");

    await c.open("/app/appointments?tab=requests");
    await c.sleep(2500);
    await c.seed("_requests", [{ ...request("rq4", inDays(7), "10:00:00"), pet_name: "Pushed Pet" }]);
    const pushed = await c.api.send("/__dev/push", { body: { topic: "appointments:clinic_" + CLINIC, table: "appointments", type: "INSERT", record: { id: "rq4", clinic_id: CLINIC, status: "pending" } } });
    c.check("s26", pushed.body.sent >= 1 && await c.waitText("Pushed Pet", 10000), "");

    await c.seed("_appts", [{ id: "ap-old", patient_id: PETS.luna.id, inferred_clinic_id: CLINIC, appointment_date: inDays(0), appointment_time: "23:30:00", service_type: "Checkup", status: "auto_cancelled", pet: { id: PETS.luna.id, name: PETS.luna.name, species: "cat", breed: "Siamese", owner_name: PETS.luna.owner, owner_phone: "01555555555" } }]);
    await c.open("/app/appointments");
    await c.waitText(PETS.mishmish.name);
    await c.sleep(1000);
    c.check("s27", !(await c.hasText(c.t("desk.act.confirm"))), "");
  },
});
