import { CLINIC, DIALOG, EMAILS, PETS, SECOND_CLINIC, clinicFlow } from "./kit.mjs";

const RIGHTS = {
  owner: { respond: true, staff: true },
  vet: { respond: true, staff: false },
  tech: { respond: false, staff: false },
  recep: { respond: false, staff: false },
};

export const k01 = clinicFlow({
  id: "K1", title: "step", lane: "c6", limitSec: 280,
  plant: { defect: "step", run: (c) => c.override("rpc/get_my_profile", { id: "77777777-7777-4777-8777-777777777777", email: EMAILS.recep, full_name: "Nour Receptionist", role: "owner", clinic_id: CLINIC, membership_status: "active", clinic_name: "Nile Paws Clinic", phone: "01012345678", preferences: {}, language: c.lang }) },
  async run(c) {
    for (const [role, rights] of Object.entries(RIGHTS)) {
      await c.signedOut("if (!sessionStorage.getItem('clean-" + role + "')) { localStorage.clear(); localStorage.setItem('i18nextLng', '" + c.lang + "'); localStorage.setItem('permissions_asked', 'true'); sessionStorage.setItem('clean-" + role + "', '1'); }");
      if (c.lang !== "en") { const session = await c.api.switchTo(role); await c.api.send("/rest/v1/profiles?id=eq." + session.user.id, { method: "PATCH", body: { language: c.lang } }); }
      c.need("s1-" + role, await c.signInForm(EMAILS[role]), "");
      if (c.lang !== "en") { const session = (await c.api.send("/__dev/session", { method: "GET" })).body; await c.api.send("/rest/v1/profiles?id=eq." + session.user.id, { method: "PATCH", body: { language: c.lang } }); await c.open("/app/dashboard"); }
      c.check("s2-" + role, await c.waitText(PETS.mishmish.name, 10000), "");
      if (role === "recep") await c.plant();
      await c.open("/app/staff");
      const invite = rights.staff ? await c.says("team.invite", 10000) : (await c.sleep(3000), await c.has("team.invite"));
      c.check("s3-" + role, invite === rights.staff, "");
      await c.open("/app/appointments?tab=requests");
      await c.waitText(PETS.rex.name, 8000);
      await c.sleep(800);
      const usable = () => c.page.eval("[...document.querySelectorAll('button')].some((b) => !b.disabled && b.getAttribute('aria-label') === " + JSON.stringify(c.t("desk.answer.accept") + ": " + PETS.rex.name) + ")");
      const answer = rights.respond ? await c.sleepUntil(usable, 10000) : (await c.sleep(2000), await usable());
      c.check("s4-" + (rights.respond ? "allowed-" : "refused-") + role, answer === rights.respond, "");
    }
  },
});

export const k12 = clinicFlow({
  id: "K12", title: "step", lane: "w1", as: "owner", limitSec: 240,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/remove_clinic_member", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/staff/invite");
    await c.type(c.t("team.inviteEmail"), "walk.invitee@example.invalid");
    await c.page.eval("(() => { const hint = " + JSON.stringify(c.t("team.jobTechHint")) + "; const radios = [...document.querySelectorAll('[role=radio], input[type=radio]')]; const hit = radios.find((r) => (r.closest('label') ?? r.parentElement)?.innerText.includes(hint) || r.innerText.includes(hint)); hit?.click(); return !!hit; })()");
    await c.act("team.send");
    c.check("s5", await c.sleepUntil(async () => (await c.calls("invite_clinic_staff")).length === 1), "");

    const menuOf = async (name) => {
      c.need("s6-" + name.split(" ")[0], await c.waitText(name), "");
      const button = "button[aria-label^=" + JSON.stringify(c.t("team.options")) + "]";
      await c.page.eval("(() => { document.querySelectorAll('[data-flow=menu]').forEach((e) => e.removeAttribute('data-flow')); [...document.querySelectorAll(" + JSON.stringify(button) + ")].find((b) => { let box = b; while (box && !box.innerText.includes(" + JSON.stringify(name) + ")) box = box.parentElement; return box && box.querySelectorAll(" + JSON.stringify(button) + ").length === 1; })?.setAttribute('data-flow', 'menu'); })()");
      await c.page.click("[data-flow=menu]");
      if (!(await c.sleepUntil(async () => c.page.eval("!!document.querySelector('[role=menu]')"), 1500))) { console.log("       click lost: the menu did not open, clicked again"); await c.page.click("[data-flow=menu]"); }
    };
    await c.open("/app/staff");
    await menuOf("Tarek Technician");
    await c.act("team.changeRole");
    await c.tap(c.t("staff.roles.veterinarian"), { within: DIALOG, any: true });
    await c.inDialog("team.confirm");
    c.check("s7", await c.sleepUntil(async () => (await c.calls("update_member_role")).length === 1), "");

    await c.plant();
    await c.open("/app/staff");
    await menuOf("Nour Receptionist");
    await c.act("team.remove");
    await c.inDialog("team.remove");
    const gone = await c.sleepUntil(async () => (await c.calls("remove_clinic_member")).length >= 1);
    c.check("s8", gone && await c.says("team.removed", 6000), "");

    await c.signInAs("tech");
    await c.open("/app/dashboard");
    await c.api.switchTo("owner");
    await c.api.rpc("remove_clinic_member", { p_membership_id: "cm4" });
    await c.api.switchTo("tech");
    await c.page.eval("document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'))");
    c.check("s9", await c.sleepUntil(async () => !(await c.path()).startsWith("/app/"), 12000), "");
  },
});

const branchSwitch = async (c) => {
  await c.navigate("/app/branch-appointments");
  await c.sleep(1500);
  await c.page.click("main [role=combobox], main select");
  await c.tap("Nile Paws Zamalek", { within: "[role=listbox]" });
  c.need("s10", await c.sleepUntil(async () => (await c.calls("aleef_select_clinic_session_branch")).length >= 1), "");
  await c.settle(10000);
};

export const k13 = clinicFlow({
  id: "K13", title: "step", lane: "data", as: "manager", limitSec: 200,
  plant: {
    defect: "step",
    run: async (c) => c.override("rpc/get_clinic_pets", await c.api.rpc("get_clinic_pets", { p_clinic_id: CLINIC })),
  },
  async run(c) {
    await c.open("/app/pets");
    c.need("s11", await c.waitText(PETS.mishmish.name), "");
    await branchSwitch(c);
    await c.plant();
    for (const [check, path] of [["no-pet-of-first", "/app/pets"], ["no-visit-of-first", "/app/appointments"], ["no-picture-or-count-of-first", "/app/dashboard"]]) {
      await c.navigate(path);
      await c.sleep(2500);
      const text = await c.text();
      const leaked = [PETS.mishmish.name, PETS.rex.name, PETS.mishmish.owner, PETS.rex.owner].filter((word) => text.includes(word));
      c.check(check, leaked.length === 0, "");
    }
  },
});

const PUSH_KEY = "push_notification_token";
const tokens = async (c) => (await c.state("push_tokens")).filter((row) => row.token === "flow-token");

async function withToken(c) {
  await c.api.rpc("upsert_push_token", { p_token: "flow-token" });
  await c.page.eval("localStorage.setItem(" + JSON.stringify(PUSH_KEY) + ", 'flow-token')");
}

export const k17 = clinicFlow({
  id: "K17", title: "step", lane: "c6", as: "owner", limitSec: 240,
  plant: { defect: "step", run: (c) => c.fault({ match: "rpc/delete_push_token", status: 500, times: 10 }) },
  async run(c) {
    await c.open("/app/appointments?tab=requests");
    c.check("s13", await c.waitText(PETS.rex.name) && (await c.path()).startsWith("/app/appointments"), "");
    await c.navigate("/app/settings");
    await c.page.eval("navigator.serviceWorker?.dispatchEvent(new MessageEvent('message', { data: { type: 'NOTIFICATION_CLICK', path: '/app/appointments' } }))");
    c.check("s14", await c.waitPath("/app/appointments", 8000), "");

    await c.open("/app/dashboard");
    await c.sleep(1500);
    await withToken(c);
    c.need("s15", (await tokens(c)).length === 1, "");
    await c.plant();
    await c.signOut();
    c.check("s16", await c.sleepUntil(async () => (await tokens(c)).length === 0, 10000), "");

    await c.clearFake();
    await c.signInAs("suspended");
    await c.open("/account-suspended");
    await withToken(c);
    await c.tap(c.t("access.signOut"));
    await c.sleep(3000);
    c.check("s17", (await tokens(c)).length === 0, "");
  },
});
