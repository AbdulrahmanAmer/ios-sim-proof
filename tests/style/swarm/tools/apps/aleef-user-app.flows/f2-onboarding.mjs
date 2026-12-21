export default {
  id: "F2", title: "onboarding", persona: "nophone", lane: "w1",
  expectFail: { "no-user-call": { match: "the guide state was read with", why: "D9: the first-run guide reads its state with GET /auth/v1/user (seen red on f78f72e9); the plan wants no such call" } },
  mutations: { "account-write-refused": { answers: [{ match: "/auth/v1/user", method: "PUT", status: 500, body: { code: 500, msg: "injected" } }] } },
  async run(c) {
    await c.open("/owner");
    c.need("sent-to-setup", await c.waitPath("/complete-profile"), "a signed-in owner without a phone is not sent to /complete-profile; at " + await c.path());
    await c.fill("cp-first", "Nour"); await c.fill("cp-last", "Newcomer"); await c.fill("cp-phone", "+201005550123");
    await c.tap(c.t("complete_profile_cta"));
    c.need("setup-lands-home", await c.waitPath("/owner"), "after the save she is at " + await c.path());
    const saves = await c.calls("/rpc/upsert_profile", "POST");
    c.check("setup-saved", saves.length === 1 && saves[0].json?.p_first_name === "Nour" && saves[0].json?.p_last_name === "Newcomer" && saves[0].json?.p_phone === "+201005550123", "upsert_profile calls: " + JSON.stringify(saves.map((s) => s.json)));

    const opened = await c.waitText(c.t("onboarding_step_of", { current: 1, total: 4 }), 20000);
    c.need("tour-opens", opened, "the first-run guide did not open on Home");
    c.check("no-user-call", (await c.calls("/auth/v1/user", "GET")).length === 0, "the guide state was read with " + (await c.calls("/auth/v1/user", "GET")).length + " GET /auth/v1/user call(s)");
    await c.tap(c.t("onboarding_skip"));
    c.need("tour-closed", await c.waitGone(c.t("onboarding_step_of", { current: 1, total: 4 })), "the guide stayed open after Skip");

    const state = () => c.page.eval("(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('aleefpal:owner-tour:v1:')); return k ? localStorage.getItem(k) : null; })()");
    const done = await c.waitFor("(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('aleefpal:owner-tour:v1:')); return k && localStorage.getItem(k) === 'done'; })()", 8000);
    const wrote = (await c.calls("/auth/v1/user", "PUT")).length;
    await c.open("/owner");
    await c.settle(4000);
    const again = await c.hasText(c.t("onboarding_step_of", { current: 1, total: 4 }));
    c.check("tour-once", done && wrote === 1 && !again, "device state " + await state() + ", account writes " + wrote + ", guide again after a reload: " + again);
  },
};
