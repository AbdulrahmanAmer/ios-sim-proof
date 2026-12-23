import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = process.argv.slice(2, 4).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./ci/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZES = [[320, 640], [360, 640], [390, 844]], TEXTS = [100, 130];
const SMALLEST = 12, LARGER = 1.2, ROWS = 2, OFF_MIDDLE = 1, SETTLED = 700;
const APPS = {
  clinic: {
    fake: ["node", "--import", HOOK, "preview/fake-supabase.mjs", "clinic", "{port}"], person: "owner", home: "/app/dashboard",
    keys: { language: "i18nextLng", asked: "permissions_asked" }, bar: ".dk-nav--low", mark: null, tabs: 4,
  },
  user: {
    fake: ["node", "preview/fake-supabase.mjs", "live", "{port}"], person: "dina", home: "/owner",
    keys: { language: "app_language", asked: "notification_permission_asked" }, bar: ".lz-collar__strap", mark: ".lz-collar__tag", tabs: 5,
  },
};
const APP = process.argv.includes("--user") ? APPS.user : APPS.clinic;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const LOOK = `(() => {
  const bar = document.querySelector("${APP.bar}"), box = bar.getBoundingClientRect(), mark = ${JSON.stringify(APP.mark)};
  const tabs = [...bar.querySelectorAll("a")].map((tab) => {
    const words = [], texts = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) for (const { 0: word, index } of text.data.matchAll(/\\S+/g)) {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const rects = [...range.getClientRects()];
      words.push({ word, rows: new Set(rects.map(({ top }) => Math.round(top))).size, left: Math.min(...rects.map(({ left }) => left)), right: Math.max(...rects.map(({ right }) => right)), top: Math.round(rects[0].top), bottom: Math.max(...rects.map(({ bottom }) => bottom)), height: rects[0].height });
    }
    const { left, width } = tab.getBoundingClientRect();
    return { left, width, isOpen: tab.getAttribute("aria-current") === "page", size: parseFloat(getComputedStyle(tab).fontSize), words };
  });
  const tag = mark && document.querySelector(mark)?.getBoundingClientRect();
  return JSON.stringify({ bar: { left: box.left, right: box.right, bottom: box.bottom, height: box.height }, tabs, tag: tag ? tag.left + tag.width / 2 : null });
})()`;

function faultsOf({ bar, tabs, tag }, text, plain) {
  const faults = tabs.length === APP.tabs ? [] : [`NOT TESTED: ${tabs.length} tabs, not ${APP.tabs}`];
  const edges = tabs.map(({ words }) => ({ label: words.map(({ word }) => word).join(" "), left: Math.min(...words.map(({ left }) => left)), right: Math.max(...words.map(({ right }) => right)) })).sort((a, b) => a.left - b.left);
  for (const { words, size } of tabs) {
    faults.push(...words.filter(({ rows }) => rows > 1).map(({ word, rows }) => `"${word}" breaks into ${rows} rows`));
    const rows = new Set(words.map(({ top }) => top)).size;
    if (rows > ROWS) faults.push(`"${words.map(({ word }) => word).join(" ")}" stands on ${rows} rows, limit ${ROWS}`);
    if (size < SMALLEST) faults.push(`letters of ${size} px, limit ${SMALLEST}`);
    if (words.some(({ bottom }) => bottom > bar.bottom + 0.5)) faults.push(`"${words[0].word}" leaves the bar at the bottom`);
  }
  edges.slice(1).forEach(({ label, left }, i) => { if (left < edges[i].right + 1) faults.push(`"${edges[i].label}" runs into "${label}", ${(left - edges[i].right).toFixed(1)} px between them`); });
  if (edges[0].left < bar.left || edges.at(-1).right > bar.right) faults.push("a word leaves the bar at its side");
  const open = tabs.find(({ isOpen }) => isOpen);
  if (!open) faults.push("NOT TESTED: no tab is open");
  if (APP.mark && open && !(Math.abs(tag - (open.left + open.width / 2)) <= OFF_MIDDLE)) faults.push(`the mark stands at ${tag}, the middle of its tab is ${open.left + open.width / 2}`);
  if (text !== 100 && !(tabs[0].words[0].height >= LARGER * (plain?.tabs[0].words[0].height ?? Infinity))) faults.push("NOT TESTED: the text is not larger");
  return [...new Set(faults)];
}

const closing = [], results = [];
fs.mkdirSync(OUT, { recursive: true });
try {
  closing.push(await startUpstream({ cmd: APP.fake, port: FAKE }));
  const api = await startFaultProxy({ port: API, upstream: "http://127.0.0.1:" + FAKE });
  closing.push(api);
  const site = await startStatic({ dir: DIST, port: SITE });
  closing.push(site);
  const browser = await launch({ port: BROWSER, profileDir: path.join(OUT, "profile") });
  closing.push(browser);
  const session = await sessionFor(api.origin, APP.person);
  for (const lang of ["en", "ar"]) for (const [width, height] of SIZES) for (const text of TEXTS) {
    await setProfileLanguage(api.origin, session, lang);
    const page = await browser.open();
    await page.viewport(width, height);
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await page.init(seedScript(api.origin, session));
    await page.init(`localStorage.setItem("${APP.keys.asked}", "true"); localStorage.setItem("${APP.keys.language}", "${lang}"); localStorage.setItem("theme", "light")`);
    await page.init(`document.addEventListener("DOMContentLoaded", () => { const style = document.createElement("style"); style.textContent = "html { -webkit-text-size-adjust: ${text}% !important; text-size-adjust: ${text}% !important; }"; document.head.append(style); })`);
    await page.send("Page.bringToFront");
    try {
      await page.goto(site.origin + APP.home);
      await page.waitFor(`!document.getElementById("boot") && document.querySelectorAll("${APP.bar} a").length > 0`, 40_000);
      await page.eval("document.fonts.ready.then(() => 1)");
      for (let tab = 0; tab < APP.tabs; tab++) {
        await page.eval(`document.querySelectorAll("${APP.bar} a")[${tab}].click(); 1`);
        await page.waitFor(`document.querySelectorAll("${APP.bar} a")[${tab}]?.getAttribute("aria-current") === "page"`, 15_000);
        await sleep(SETTLED);
        const name = [lang, width, text, tab].join("-"), seen = JSON.parse(await page.eval(LOOK));
        const plain = results.find((one) => one.name === [lang, width, 100, tab].join("-"))?.seen;
        results.push({ name, faults: faultsOf(seen, text, plain), seen });
        console.log(JSON.stringify({ name, faults: results.at(-1).faults, tabs: seen.tabs.map(({ width: wide, words }) => words.map(({ word }) => word).join(" ") + " " + Math.round(wide)) }));
        await page.screenshot(path.join(OUT, name + ".png"));
      }
    } catch (error) {
      results.push({ name: [lang, width, text, "crash"].join("-"), faults: ["CRASH " + String(error.message).slice(0, 300)] });
      console.log(JSON.stringify(results.at(-1)));
    }
    await page.close();
  }
} finally {
  fs.writeFileSync(path.join(OUT, "bar-words.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
const wanted = 2 * SIZES.length * TEXTS.length * APP.tabs, red = results.filter(({ faults }) => faults.length).length;
console.log(`${results.length} of ${wanted} rows, ${red} red`);
process.exitCode = results.length === wanted && red === 0 ? 0 : 1;
