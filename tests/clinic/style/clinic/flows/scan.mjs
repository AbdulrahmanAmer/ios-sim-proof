import { PETS, clinicFlow, fakeCameraScript, inDays, openVisit } from "./kit.mjs";

export const k02 = clinicFlow({
  id: "K2", title: "step", lane: "c3", as: "owner", limitSec: 200,
  plant: {
    defect: "step",
    run: async (c) => c.override("rpc/lookup_pet_by_id", await c.api.rpc("lookup_pet_by_id", { p_pet_id: PETS.mishmish.code, p_clinic_id: "c1111111-1111-4111-8111-111111111111" })),
  },
  async run(c) {
    await c.open("/app/scan");
    await c.lookUp(PETS.mishmish);
    await c.navigate("/app/dashboard");
    await c.sleep(800);
    await c.navigate("/app/scan");
    await c.sleep(1000);
    await c.plant();
    if (await c.has("scanDesk.next_pet")) await c.act("scanDesk.next_pet");
    await c.lookUp(PETS.rex);
    const text = await c.text();
    const old = [PETS.mishmish.name, PETS.mishmish.owner].filter((word) => text.includes(word));
    c.check("s1", old.length === 0, "");
    await c.startVisit();
    await c.sleep(2000);
    const sent = (await c.calls("start_clinic_visit")).at(-1)?.args ?? {};
    c.check("s2", sent.p_pet_id === PETS.rex.id && sent.p_appointment_id !== "ap1", "");
  },
});

const live = (c) => c.page.eval("(window.__tracks ?? []).filter((t) => t.readyState === 'live').length");
const started = (c) => c.sleepUntil(async () => (await c.page.eval("(window.__tracks ?? []).length")) > 0, 10000);

async function openCamera(c, delayMs) {
  await c.page.init(fakeCameraScript(delayMs));
  await c.open("/app/scan");
  await c.act("scanDesk.camera_open", { within: "main" });
}

export const k03 = clinicFlow({
  id: "K3", title: "step", lane: "c3", as: "owner", limitSec: 200,
  plant: { defect: "step", run: (c) => c.page.init("MediaStreamTrack.prototype.stop = function () {};") },
  async run(c) {
    await c.plant();
    await openCamera(c, 0);
    c.check("s3", await started(c), "");
    await c.press(c.t("scanDesk.camera_close"));
    c.check("s4", await c.sleepUntil(async () => (await live(c)) === 0, 5000), "");
    await c.act("scanDesk.camera_open", { within: "main" });
    await c.sleepUntil(async () => (await live(c)) > 0);
    await c.navigate("/app/dashboard");
    c.check("s5", await c.sleepUntil(async () => (await live(c)) === 0, 5000), "");
    await openCamera(c, 3000);
    await c.sleep(600);
    await c.navigate("/app/settings");
    await c.sleep(4500);
    c.check("s6", (await live(c)) === 0, "");
  },
});

const owned = (id, createdDaysAgo, name, visit) => ({ id, qr_session_id: visit, pet_id: PETS.mishmish.id, custom_name: name, custom_interval_months: 12, administered_at: inDays(-createdDaysAgo), administered_by_type: "clinic", administered_by_clinic_id: "c1111111-1111-4111-8111-111111111111", next_due_at: inDays(300), created_at: new Date(Date.now() - createdDaysAgo * 86400000).toISOString() });

export const k11 = clinicFlow({
  id: "K11", title: "step", lane: "motion", as: "owner", limitSec: 220,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/correct_clinic_vaccination_date", status: 500, times: 10 }) },
  async run(c) {
    const { session_id: visit } = await openVisit(c, PETS.mishmish);
    const seeded = await c.api.send("/rest/v1/pet_vaccinations", { body: owned("pv-old", 10, "Old Entry", visit) });
    c.need("s7", seeded.status < 300, "");
    await c.open("/app/pets/" + PETS.mishmish.id + "?tab=vaccinations");
    await c.act("vaccines.log");
    await c.choose(c.t("vaccines.field.vaccine"), c.t("vaccines.other"));
    await c.type(c.t("vaccines.field.customName"), "Flow Vaccine");
    await c.type(c.t("vaccines.field.customMonths"), "12");
    await c.inDialog("vaccines.save");
    c.check("s8", await c.waitText("Flow Vaccine") && (await c.state("pet_vaccinations?select=id,custom_name")).some((entry) => entry.custom_name === "Flow Vaccine"), "");
    const correct = new RegExp(c.t("vaccines.correct_other").split("(")[0].trim());
    const keys = await c.page.eval("[...document.querySelectorAll('button')].filter((b) => new RegExp(" + JSON.stringify(correct.source) + ").test(b.innerText)).length");
    c.check("s9", keys === 1, "");
    await c.plant();
    await c.tap(correct);
    await c.setValue("input[type=date]", inDays(-2));
    await c.act("vaccines.saveDate");
    c.check("s10", await c.says("vaccines.corrected", 8000), "");
  },
});
