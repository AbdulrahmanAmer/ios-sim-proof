import { COMING_SOON } from "./answers.mjs";

export const PRIVATE_GATE = { match: "rpc/aleef_prelaunch_status", status: 200, body: { required: true, allowed: false, active: true, settings: { mode: "live" } } };

export default {
  id: "F1", title: "sign-up refused", persona: null, lane: "w1",
  answers: [PRIVATE_GATE],
  mutations: {
    "other-refusal": ({ site }) => ({ answers: [{ match: "/auth/v1/authorize", status: 302, headers: { location: site + "/auth/login#error=access_denied&error_code=signup_disabled&error_description=" + encodeURIComponent(COMING_SOON).replace(/%20/g, "+") } }] }),
  },
  async run(c) {
    await c.open("/auth/register");
    const held = await c.waitText(c.t("launch_title_default"));
    const form = await c.page.eval("!!document.querySelector('#firstName, #password')");
    const signUps = (await c.calls("/auth/v1/signup")).length;
    c.check("register-held", held && !form && signUps === 0, "held=" + held + " registerForm=" + form + " signUpCalls=" + signUps);

    await c.open("/auth/login");
    c.need("login-open", await c.waitText(c.t("sign_in_button")), "the sign-in screen did not open on a private pre-launch");
    await c.tap(c.t("continue_with_google"));
    const consentCalls = async () => (await c.calls("/auth/v1/authorize")).length;
    for (let i = 0; i < 40 && (await consentCalls()) === 0; i++) await c.sleep(250);
    const back = await c.waitPath("/auth/login");
    const asked = await consentCalls();
    c.check("google-asked", back && asked === 1, "back=" + back + " authorizeCalls=" + asked);
    const said = await c.waitText(c.t("signup_invitation_only"), 10000);
    const address = await c.page.eval("location.pathname + location.search + location.hash");
    c.check("google-refused", said && !/error/.test(address), "invitation-only text shown=" + said + ", address " + address + ", text: " + (await c.text()).slice(0, 160));
  },
};
