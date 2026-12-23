import fs from "node:fs";
import path from "node:path";
import { wrapFlow } from "../../style/swarm/tools/suite/flows/wrap.mjs";

export { defaults } from "../../style/swarm/tools/apps/ios-cutout.answers.mjs";

const SHOTS = path.resolve(process.env.SHOTS ?? "proof/unread/shots");
fs.mkdirSync(SHOTS, { recursive: true });
const unread = {
  id: "ACCOUNT-UNREAD", title: "signed in, nothing kept, the first account check fails", lane: "w1", persona: "dina", limitSec: 240,
  allowFailed: ["/rest/v1/profiles", "/rest/v1/account_actions"], allowConsole: ["Error checking the signed-in account"],
  async run(c) {
    const shot = (name) => c.page.screenshot(path.join(SHOTS, [name, c.lang, c.width, process.env.THEME ?? "light"].join("-") + ".png"));
    const down = () => process.env.PLANT_ANSWER ? null : c.answer("/rest/v1/profiles", { status: 503, body: { code: "503", message: "injected" } });
    const up = () => fetch(c.overlay + "/__flow/answer", { method: "DELETE", signal: AbortSignal.timeout(8000) });
    const keys = () => c.page.eval("Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).length");
    const theme = process.env.THEME ?? "light";
    await c.page.init("localStorage.setItem('theme', " + JSON.stringify(theme) + ")");
    await down();
    await c.open("/owner");
    c.need("says-no-server", await c.waitText(c.t("network_error"), 60000), "at " + await c.path() + ": " + await c.text());
    await c.waitFor("!document.getElementById('boot')", 15000);
    await c.sleep(600);
    c.check("theme-on", (await c.page.eval("document.documentElement.classList.contains('dark') + ' ' + getComputedStyle(document.body).backgroundColor")).startsWith(String(theme === "dark")), "page is not " + theme);
    await shot("1-unread");
    c.check("two-keys", (await c.hasText(c.t("try_again"))) && (await c.hasText(c.t("log_out_button"))), await c.text());
    c.check("still-signed-in", (await keys()) === 1 && (await c.path()) === "/owner", "keys " + await keys() + ", at " + await c.path());
    c.check("no-sideways", await c.page.eval("document.documentElement.scrollWidth <= innerWidth"), "wider than the screen");
    const reads = async () => (await c.calls("/rest/v1/profiles", "GET")).length;
    const tapAsks = async () => {
      const before = await reads();
      await c.tap(c.t("try_again"));
      for (let i = 0; i < 8 && (await reads()) === before; i++) await c.sleep(150);
      return (await reads()) > before;
    };
    c.check("asks-again", await tapAsks(), "no profile read within 1.2 s of the tap");
    await shot("2-trying");
    await c.waitFor("[...document.querySelectorAll('main button')].every((b) => !b.disabled)", 60000);
    c.check("still-here-while-down", await c.hasText(c.t("network_error")), await c.text());
    await up();
    c.check("asks-when-back", await tapAsks(), "no profile read within 1.2 s of the tap");
    c.need("opens-home", await c.waitText("Dina", 30000), "at " + await c.path() + ": " + await c.text());
    await c.sleep(1500);
    await shot("3-home");
    await c.page.eval("(async () => { for (const k of Object.keys(localStorage)) if (!/^sb-|^app_language$|^theme$/.test(k)) localStorage.removeItem(k); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); })()");
    await down();
    await c.open("/owner");
    c.need("says-no-server-again", await c.waitText(c.t("network_error"), 60000), "at " + await c.path() + ": " + await c.text());
    await c.waitFor("!document.getElementById('boot')", 15000);
    await c.tap(c.t("log_out_button"));
    c.need("leaves", await c.waitPath("/auth/login", 20000), await c.path());
    c.check("signed-out", (await keys()) === 0, "session keys " + await keys());
    await up();
  },
};

export const flows = [unread].map((def) => wrapFlow(def, { appDir: "aleef-user-app" }));
