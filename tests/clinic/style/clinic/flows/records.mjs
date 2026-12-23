import { CLINIC, PETS, SECOND_CLINIC, clinicFlow, openVisit } from "./kit.mjs";

const MARK = "Walkmedical Dermatitis";
const FILE = "walkmedical-result.jpg";

const onDevice = (c) => c.page.eval(`(async () => {
  let kept = Object.entries(localStorage).concat(Object.entries(sessionStorage)).join(' ');
  for (const info of await indexedDB.databases?.() ?? []) {
    const db = await new Promise((r) => { const open = indexedDB.open(info.name); open.onsuccess = () => r(open.result); open.onerror = () => r(null); });
    for (const store of db?.objectStoreNames ?? []) kept += JSON.stringify(await new Promise((r) => { const all = db.transaction(store).objectStore(store).getAll(); all.onsuccess = () => r(all.result); all.onerror = () => r([]); }));
    db?.close();
  }
  for (const name of await caches?.keys?.() ?? []) for (const request of await (await caches.open(name)).keys()) kept += request.url + ' ' + await (await (await caches.open(name)).match(request)).text();
  return kept;
})()`);

export const k10 = clinicFlow({
  id: "K10", title: "step", lane: "data", as: "owner", limitSec: 240,
  plant: { defect: "step", run: (c) => c.page.eval("localStorage.setItem('aleef-kept', " + JSON.stringify(MARK) + ")") },
  async run(c) {
    await openVisit(c, PETS.mishmish);
    await c.open("/app/pets/" + PETS.mishmish.id + "?tab=medical");
    await c.sleep(2000);
    await c.type(c.t("visitCare.diagnosis"), MARK);
    await c.act("visitCare.save_record");
    c.need("s1", await c.sleepUntil(async () => (await c.calls("add_pet_medical_record")).length === 1), "");
    await c.sleep(1500);
    await c.uploadImage("input[type=file]", FILE);
    c.need("s2", await c.sleepUntil(async () => (await c.calls("aleef_register_medical_attachment")).length === 1, 15000), "");
    await c.sleep(1500);
    await c.sleep(7000);
    await c.act("visitCare.document_view");
    c.check("s3", await c.sleepUntil(() => c.page.eval("[...document.querySelectorAll('[data-sonner-toast], [role=alert], [role=dialog] iframe, [role=dialog] canvas')].some((e) => e.getClientRects().length)"), 8000), "");
    const path = (await c.calls("aleef_register_medical_attachment"))[0].args.p_storage_path;
    await c.open("/app/pets/" + PETS.mishmish.id + "?tab=medical");
    c.check("s4", await c.waitText(MARK), "");
    await c.navigate("/app/settings");
    await c.signOut();
    c.need("s5", await c.sleepUntil(async () => !(await c.path()).startsWith("/app/")), "");
    await c.sleep(1500);
    await c.plant();
    const kept = await onDevice(c);
    c.check("s6", !kept.includes(MARK) && !kept.includes(FILE), "");
    const anonymous = await c.api.send("/storage/v1/object/pet-medical-documents/" + path, { method: "GET" });
    c.check("s7", anonymous.status >= 400, "");
  },
});

const LISTS = [
  { name: "today", path: "/app/appointments", read: "rpc/get_clinic_appointments" },
  { name: "requests", path: "/app/appointments?tab=requests", read: "rpc/get_appointment_requests" },
  { name: "follow-ups", path: "/app/appointments?tab=follow-ups", read: "rpc/get_clinic_follow_ups" },
  { name: "pets", path: "/app/pets", read: "rpc/get_clinic_pets" },
  { name: "staff", path: "/app/staff", read: "rpc/get_clinic_memberships" },
  { name: "notifications", path: "/app/notifications", read: "rest/v1/clinic_notifications" },
  { name: "support", path: "/app/support", read: "rest/v1/clinic_support_requests" },
  { name: "vaccinations", path: "/app/vaccinations", read: "rpc/get_clinic_vaccination_reminders_summary" },
];

const offersRetry = (c) => c.waitText(new RegExp([c.t("common.retry"), c.t("access.tryAgain")].join("|")), 15000);

export const k14 = clinicFlow({
  id: "K14", title: "step", lane: "data", as: "owner", limitSec: 420,
  plant: { defect: "step", run: (c) => c.override("rpc/get_clinic_pets", { success: true, data: [] }) },
  async run(c) {
    await c.plant();
    for (const list of LISTS) {
      await c.clearFaults();
      await c.fault({ match: list.read, status: 500, times: 30 });
      await c.open(list.path);
      c.check("s8-" + list.name, await offersRetry(c), "");
    }
  },
});

export const k16 = clinicFlow({
  id: "K16", title: "step", lane: "prep", as: "manager", limitSec: 220,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/aleef_get_clinic_export_manifest", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/settings/export");
    await c.sleep(1500);
    await c.tap(c.t("export_one_pet"), { within: "main" });
    await c.sleep(600);
    if (!(await c.page.eval("!!document.querySelector('[role=listbox]')"))) await c.page.click("#export-scope");
    await c.tap(new RegExp(PETS.mishmish.name), { within: "[role=listbox]" });
    c.need("s9", await c.page.eval("document.querySelector('#export-scope')?.textContent.includes(" + JSON.stringify(PETS.mishmish.name) + ")"), "");
    await c.navigate("/app/branch-appointments");
    await c.sleep(1500);
    await c.tap("Nile Paws Zamalek", { within: "main" });
    c.need("s10", await c.sleepUntil(async () => (await c.calls("aleef_select_clinic_session_branch")).length >= 1), "");
    await c.settle(10000);
    await c.navigate("/app/settings/export");
    await c.sleep(1500);
    c.check("s11", !(await c.page.eval("!!document.querySelector('#export-scope')")), "");
    await c.plant();
    await c.act("export_prepare");
    c.check("s12", await c.says("export_download", 10000), "");
    await c.sleepUntil(async () => (await c.calls("aleef_get_clinic_export_manifest")).length > 0, 10000);
    const manifest = (await c.calls("aleef_get_clinic_export_manifest")).at(-1)?.args ?? {};
    c.check("s13", manifest.p_clinic_id === SECOND_CLINIC && (await c.calls("aleef_get_clinic_patient_export_manifest")).length === 0, "");
    await c.page.eval("(() => { const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (blob) => { window.__file = blob; return make(blob); }; addEventListener('click', (e) => { const link = e.target.closest?.('a[download]'); if (link) window.__fileName = link.download; }, true); })()");
    await c.act("export_download");
    c.need("s14", await c.sleepUntil(async () => c.page.eval("!!window.__fileName && !!window.__file"), 10000), "");
    const saved = await c.page.eval("(async () => ({ name: window.__fileName, text: await window.__file.text() }))()");
    const names = (clinic) => new RegExp('"clinic_name"\\s*:\\s*"' + clinic + '"').test(saved.text);
    c.check("s15", /\.zip$/.test(saved.name) && /zamalek/i.test(saved.name) && saved.text.includes("clinic-export.json") && names("Nile Paws Zamalek") && !names("Nile Paws Clinic"), "");
  },
});
