import { PRIVATE_GATE } from "./f1-signup-refused.mjs";

const NUMBER = "+201005550199", CODE = "123456";

async function cursorIn(c, css) {
  await c.waitFor("!!document.querySelector(" + JSON.stringify(css) + ")");
  await c.sleep(400);
  return c.page.eval("(() => { const field = document.querySelector(" + JSON.stringify(css) + "), b = field.getBoundingClientRect(), dialog = field.closest('[role=dialog]'); let moved = 0;" +
    "for (let e = field.parentElement; e; e = e === dialog ? null : e.parentElement) moved += e.scrollTop; moved = Math.round(moved);" +
    "const on = document.activeElement === field, seen = b.top >= 0 && b.bottom <= innerHeight, needed = b.bottom + moved > innerHeight;" +
    "return { ok: on && seen && (moved === 0 || needed), said: 'cursor in it ' + on + ', above the keyboard ' + seen + ' (' + Math.round(b.bottom) + ' of ' + innerHeight + '), moved ' + moved }; })()");
}
const type = (c, text) => c.page.eval("document.execCommand('insertText', false, " + JSON.stringify(text) + ")");
const keyboard = (c, open) => c.page.viewport(c.width, open ? 508 : 844);

export default {
  id: "F12", title: "a step of one field keeps the cursor", persona: "dina", lane: "w1",
  answers: [
    { match: "/functions/v1/send-phone-otp", method: "POST", status: 200, body: { success: true, ok: true } },
    { match: "/functions/v1/change-phone-otp-confirm", method: "POST", status: 200, body: { success: true, ok: true } },
  ],
  mutations: { "register-held": { late: true, answers: [PRIVATE_GATE] } },
  async run(c) {
    const inside = { within: "[role=dialog]" };
    await c.open("/owner/profile/settings");
    await c.tap(c.t("change_phone_label"));
    c.need("phone-opens", await c.waitText(c.t("step_1_reauth")), "the phone dialog did not open");
    await keyboard(c, true);
    await c.fill("cp-password", "dummy-password-1");
    await c.tap(c.t("continue_button"), inside);
    const number = await cursorIn(c, "#cp-new-phone");
    c.check("cursor-new-number", number.ok, number.said);
    await type(c, NUMBER);
    await c.tap(c.t("send_otp_button"), inside);
    const code = await cursorIn(c, "[role=dialog] input[autocomplete=one-time-code]");
    c.check("cursor-code", code.ok, code.said);
    await type(c, CODE);
    await c.waitText(c.t("phone_changed_success"), 8000);
    const sent = (await c.calls("/functions/v1/change-phone-otp-confirm", "POST")).map((x) => JSON.stringify(x.json));
    c.check("typed-without-a-tap", sent.length === 1 && sent[0].includes(CODE) && sent[0].includes(NUMBER.slice(1)), "confirm calls: " + sent.join(" "));

    await keyboard(c, false);
    await c.open("/owner/profile/settings");
    await c.tap(c.t("delete_account_label"));
    c.need("delete-opens", await c.waitText(c.t("delete_account_what_goes")), "the delete dialog did not open");
    await keyboard(c, true);
    await c.tap(c.t("delete_account_continue"), inside);
    const secret = await cursorIn(c, "#deletePassword");
    c.check("cursor-password", secret.ok, secret.said);

    await keyboard(c, false);
    await c.signOutDevice();
    await c.applyMutation();
    await c.open("/auth/register");
    if (!await c.waitFor("!!document.querySelector('#firstName')", 8000)) { c.check("cursor-register", false, "no sign-up form: " + (await c.text()).slice(0, 120)); return; }
    await keyboard(c, true);
    await c.fill("firstName", "Mona");
    await c.tap(c.t("continue_button"));
    const mail = await cursorIn(c, "#email");
    await type(c, "mona@example.com");
    await c.tap(c.t("continue_button"));
    const chosen = await cursorIn(c, "#password");
    await type(c, "longenough1");
    const typed = await c.page.eval("document.querySelector('#password').value");
    c.check("cursor-register", mail.ok && chosen.ok && typed === "longenough1", "e-mail: " + mail.said + "; password: " + chosen.said + "; typed " + typed.length + " letters");
  },
};
