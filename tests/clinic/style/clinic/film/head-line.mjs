import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = process.argv.slice(2, 4).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./ci/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566, HOME = "/app/dashboard", WIDTHS = [320, 360, 390];
const LINE = ".fr-head__words h1 + *";
const LINES = {
  en: {
    old: "Good afternoon, Mariam. 1 pet in the clinic, 2 late, 1 request to answer.",
    busy: "1 inside, 2 late, 1 request to answer.",
    busiest: "12 inside, 11 late, 14 requests to answer.",
    quiet: "Good afternoon, Mariam.",
  },
  ar: {
    old: "مساء الخير يا مريم. أليف في العيادة، أليفان متأخران، طلب بانتظار ردك.",
    busy: "أليف في العيادة، أليفان متأخران، طلب بانتظار ردك.",
    busiest: "12 أليفًا في العيادة، 11 أليفًا متأخرًا، 14 طلبًا بانتظار ردك.",
    short: "1 بالداخل، 2 متأخر، 1 بانتظار ردك.",
    shortest: "12 بالداخل، 11 متأخر، 14 بانتظار ردك.",
    quiet: "مساء الخير يا مريم.",
  },
};
const closing = [], results = [];
fs.mkdirSync(OUT, { recursive: true });
try {
  closing.push(await startUpstream({ cmd: ["node", "--import", HOOK, "preview/fake-supabase.mjs", "clinic", "{port}"], port: FAKE }));
  const api = await startFaultProxy({ port: API, upstream: "http://127.0.0.1:" + FAKE });
  closing.push(api);
  const site = await startStatic({ dir: DIST, port: SITE });
  closing.push(site);
  const browser = await launch({ port: BROWSER, profileDir: path.join(OUT, "profile") });
  closing.push(browser);
  const session = await sessionFor(api.origin, "owner");
  for (const [lang, lines] of Object.entries(LINES)) for (const width of WIDTHS) {
    await setProfileLanguage(api.origin, session, lang);
    const page = await browser.open();
    await page.viewport(width, 844);
    await page.init(seedScript(api.origin, session));
    await page.init('localStorage.setItem("permissions_asked", "true"); localStorage.setItem("i18nextLng", ' + JSON.stringify(lang) + '); localStorage.setItem("theme", "light")');
    await page.goto(site.origin + HOME);
    await page.waitFor('!document.getElementById("boot") && document.querySelector(".dk-headpiece:not(.is-loading)") && document.querySelector(' + JSON.stringify(LINE) + ')', 40_000);
    for (const [name, words] of Object.entries(lines)) {
      const measured = JSON.parse(await page.eval(`(async () => {
        await document.fonts.ready;
        const line = document.querySelector(${JSON.stringify(LINE)});
        line.textContent = ${JSON.stringify(words)};
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const range = document.createRange();
        range.selectNodeContents(line);
        const style = getComputedStyle(line), ink = document.createElement("canvas").getContext("2d");
        ink.font = style.font;
        return JSON.stringify({ rows: new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size, room: Math.round(line.getBoundingClientRect().width), needs: Math.round(ink.measureText(line.textContent).width), font: style.font, hero: Math.round(document.querySelector(".dk-headpiece").getBoundingClientRect().top) });
      })()`));
      results.push({ lang, width, name, words, ...measured });
      console.log(JSON.stringify(results.at(-1)));
      await page.screenshot(path.join(OUT, [lang, width, name].join("-") + ".png"));
    }
    await page.close();
  }
} finally {
  fs.writeFileSync(path.join(OUT, "head-line.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
process.exitCode = results.length === WIDTHS.length * Object.values(LINES).flatMap(Object.keys).length ? 0 : 1;
