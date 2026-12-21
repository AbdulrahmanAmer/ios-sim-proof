const KARIM_FIRST = "Karim";
const HERS = ["Dina", "Mishmish", "Rex", "dummy.owner", "11111111-1111-4111-8111-111111111111"];

const STORES = `(async () => {
  const out = [];
  for (const store of [localStorage, sessionStorage]) for (let i = 0; i < store.length; i++) { const k = store.key(i); out.push(k + '=' + store.getItem(k)); }
  try { for (const db of (await indexedDB.databases?.()) ?? []) out.push('indexedDB:' + db.name); } catch (e) {}
  try { for (const k of await caches.keys()) out.push('cache:' + k); } catch (e) {}
  return out.join('\\n');
})()`;

export default {
  id: "F10", title: "sign-out wipe", persona: "dina", lane: "w1",
  mutations: {
    "appointments-answer-first-owner": async ({ proxy }) => {
      const hers = await (await fetch(proxy + "/rest/v1/appointments?user_id=eq.11111111-1111-4111-8111-111111111111", { signal: AbortSignal.timeout(8000) })).json();
      return { answers: [{ match: "/rest/v1/rpc/get_user_appointments", method: "POST", status: 200, body: hers }] };
    },
    "token-answers-first-owner": async ({ proxy }) => {
      const { sessionFor } = await import("../../suite/login.mjs");
      return { answers: [{ match: "/auth/v1/token", method: "POST", status: 200, body: await sessionFor(proxy, "dina") }] };
    },
  },
  async run(c) {
    await c.open("/owner");
    c.need("signed-in", await c.waitText("Mishmish", 15000) && await c.waitText("Dina"), "Dina's Home did not show her: " + (await c.text()).slice(0, 120));
    const before = await c.page.eval(STORES);
    c.check("session-stored", /sb-.*-auth-token=/.test(before), "no session key in storage while signed in");

    await c.navigate("/owner/appointments");
    c.need("hers-read", await c.waitText("Nile Paws Clinic"), "Dina's appointments did not show her visit: " + (await c.text()).slice(0, 140));

    await c.navigate("/owner/profile/settings");
    c.need("settings", await c.waitText(c.t("log_out_button")), "no Log Out on Settings");
    await c.tap(c.t("log_out_button"));
    c.need("signed-out", await c.waitPath("/auth/login"), "after Log Out she is at " + await c.path());
    await c.signOutDevice();
    await c.sleep(1500);
    const after = await c.page.eval(STORES);
    const left = HERS.filter((w) => after.includes(w));
    c.check("device-clean", !/sb-.*-auth-token=/.test(after) && left.length === 0, "after sign-out the stores still hold: session=" + /sb-.*-auth-token=/.test(after) + ", her words: " + left.join(", "));
    c.check("pages-closed", !(await c.hasText("Mishmish")) && !(await c.hasText("Dina")), "her pets or name are still on the screen: " + (await c.text()).slice(0, 120));
    await c.navigate("/owner/pets");
    c.check("protected-after", await c.waitPath(/^\/($|auth\/login)/), "/owner/pets opened for nobody: at " + await c.path());

    await c.switchPersona("karim");
    await c.patch("profiles?id=eq.44444444-4444-4444-8444-444444444444", { language: c.lang });
    await c.fault({ match: "/rest/v1/rpc/get_user_appointments", delayMs: 6000, times: 99 });
    await c.navigate("/auth/login");
    c.need("sign-in-screen", await c.waitText(c.t("sign_in_button")), "no sign-in screen after Log Out: at " + await c.path());
    await c.fill("email", "karim.owner@example.invalid");
    await c.fill("password", "not-a-real-password-1");
    await c.tap(c.t("sign_in_button"), { within: "form" });
    c.need("second-signs-in", await c.waitPath("/owner", 20000), "Karim did not get in: at " + await c.path());
    await c.waitText(KARIM_FIRST, 10000);
    await c.sleep(1500);
    const home = await c.text();
    await c.navigate("/owner/appointments");
    const apptsOpen = await c.waitText(c.t("my_appointments"), 10000);
    await c.sleep(2000);
    const whileHisReadIsOnItsWay = apptsOpen ? await c.text() : "";
    await c.clearFaults();
    await c.settle(9000);
    const afterHisReadAnswered = apptsOpen ? await c.text() : "";
    const text = home + " | " + whileHisReadIsOnItsWay + " | " + afterHisReadAnswered;
    const leaked = [...HERS, "Nile Paws", "Giza Vet"].filter((w) => text.includes(w));
    if (!apptsOpen) leaked.push("(the appointments screen did not open)");
    const stores = await c.page.eval(STORES);
    const leakedStores = HERS.filter((w) => stores.includes(w));
    c.check("no-leak", text.includes(KARIM_FIRST) && leaked.length === 0 && leakedStores.length === 0, "Karim shown=" + text.includes(KARIM_FIRST) + "; her words on screen: " + leaked.join(", ") + "; in storage: " + leakedStores.join(", "));
  },
};
