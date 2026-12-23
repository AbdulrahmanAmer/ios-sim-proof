import { CLINIC, clinicFlow, fakeCameraScript } from "./kit.mjs";

const HOURS = "Sat 07:15-13:45, Sun 09:30-18:15";

export const k15 = clinicFlow({
  id: "K15", title: "step", lane: "c5", as: "owner",
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/update_clinic_profile", status: 500, times: 10 }) },
  async run(c) {
    await c.patch("clinics?id=eq." + CLINIC, { working_hours: HOURS, working_days: "Sat, Sun", location_url: "https://www.google.com/maps?q=29.98,31.13", logo_path: CLINIC + "/logo.png", description: "A dummy clinic in Maadi that sees cats and dogs every day except Friday, with its own lab and pharmacy." });
    await c.plant();
    await c.open("/app/clinic/profile");
    c.need("s1", await c.says("clinic_save"), "");
    await c.sleep(1500);
    await c.act("clinic_save");
    c.check("s2", await c.waitText(c.t("clinic_saved"), 10000), "");
    const stored = String((await c.state("clinics?id=eq." + CLINIC))[0].working_hours);
    const week = Object.fromEntries(JSON.parse(stored.startsWith("[") ? stored : "[]").map((entry) => [entry.day, entry.hours]));
    c.check("s3", week.Saturday === "7:15 AM - 1:45 PM" && week.Sunday === "9:30 AM - 6:15 PM" && week.Monday === "Closed", "");
  },
});

export const k18 = clinicFlow({
  id: "K18", title: "step", lane: "c1", as: "owner", limitSec: 200,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/aleef_prelaunch_status", status: 500, times: 10 }) },
  async run(c) {
    const typed = "Half written ticket subject";
    const held = () => c.page.eval("[...document.querySelectorAll('input')].some((i) => i.value === " + JSON.stringify(typed) + ")");
    const recheck = () => c.page.eval("document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'))");
    await c.open("/app/support");
    c.need("s4", await c.page.eval("sessionStorage.getItem('aleef_start_film') !== null"), "");
    const pressed = Date.now();
    await c.page.eval("window.__before = true; location.reload()");
    const back = await c.waitFor("!window.__before && !document.getElementById('boot') && !!document.querySelector('h1')", 20000);
    console.log("       reload in the same tab: page without the film after " + (Date.now() - pressed) + " ms");
    c.check("s5", back && Date.now() - pressed < 6000, "");
    if (!(await c.hasText(c.t("support.subject")))) await c.tap(c.t("support.write"));
    await c.type(c.t("support.subject"), typed);
    c.need("s6", await held(), "");
    await c.fault({ match: "rpc/aleef_prelaunch_status", status: 500, times: 1 });
    await c.plant();
    await recheck();
    await c.sleep(5000);
    c.check("s7", await held(), "");
    await c.fault({ match: "rpc/aleef_prelaunch_status", status: 500, times: 2 });
    await recheck();
    await c.sleep(5000);
    c.check("s8", await held(), "");
    await c.clearFake();
    await c.override("rpc/aleef_prelaunch_status", { required: true, allowed: false, active: true, can_manage: false, settings: { mode: "coming_soon", countdown_target: "2027-01-01T00:00:00+02:00" } });
    await c.signedOut();
    await c.open("/get-started");
    for (const [field, value] of [["clinic", "Flow Clinic"], ["contact", "Flow Person"], ["phone", "01000000000"], ["email", "flow@example.invalid"], ["area", "Maadi"]]) await c.page.type("#interest-" + field, value);
    await c.page.click("#interest-consent");
    await c.act("launch.interest.send");
    c.check("s9", await c.sleepUntil(async () => (await c.state("_interest")).length === 1, 10000), "");
  },
});

const messages = (c) => c.state("clinic_support_messages");

export const k19 = clinicFlow({
  id: "K19", title: "step", lane: "c5", as: "owner", limitSec: 240,
  plant: { defect: "step", run: (c) => c.fault({ match: "rest/v1/clinic_support_messages", status: 500, times: 10 }) },
  async run(c) {
    await c.page.init(fakeCameraScript());
    await c.page.init("(() => { window.__rec = []; const Real = window.MediaRecorder; if (!Real) return; window.MediaRecorder = class extends Real { constructor(...given) { super(...given); window.__rec.push('new'); for (const name of ['start', 'dataavailable', 'stop', 'error']) this.addEventListener(name, () => window.__rec.push(name)); } stop() { window.__rec.push('asked to stop'); super.stop(); } }; })();");
    await c.open("/app/support");
    if (!(await c.hasText(c.t("support.subject")))) await c.tap(c.t("support.write"));
    await c.type(c.t("support.subject"), "Flow ticket");
    await c.type(c.t("support.message"), "Written by the flow");
    await c.tap(c.t("support.send"));
    c.check("s10", await c.sleepUntil(async () => (await c.state("clinic_support_requests")).some((entry) => entry.subject === "Flow ticket")), "");

    await c.open("/app/support?subject=Prefilled%20subject&body=Prefilled%20body");
    c.check("s11", await c.sleepUntil(() => c.page.eval("[...document.querySelectorAll('input')].some((i) => i.value === 'Prefilled subject') && [...document.querySelectorAll('textarea')].some((i) => i.value === 'Prefilled body')")), "");

    await c.open("/app/support");
    await c.tap("Flow ticket", { any: true });
    await c.plant();
    await c.type(c.t("support.reply"), "A reply from the flow");
    await c.tap(c.t("support.send"));
    c.check("s12", await c.sleepUntil(async () => (await messages(c)).some((entry) => entry.content === "A reply from the flow"), 8000), "");
    await c.clearFaults();
    await c.press(c.t("support.voice.record"));
    await c.sleep(1500);
    await c.press(c.t("support.voice.stop"));
    await c.sleep(800);
    c.check("s13", !(await c.has("support.voice.recording")), "");
    await c.press(c.t("support.send"));
    c.check("s14", await c.sleepUntil(async () => (await messages(c)).some((entry) => String(entry.attachment_url ?? "").length > 0), 10000), "");
  },
});
