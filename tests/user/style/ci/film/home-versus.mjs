import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [OUT, NOW, NEXT] = process.argv.slice(2, 5).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZE = [390, 844], HOME = "/owner", PERSON = "dina", LATE = ["/rest/v1/pets", "/rest/v1/memberships"], DELAYS = [0, 1500, 5000], AFTER = 900;
const BUNDLES = { now: NOW, next: NEXT };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const WATCH = `(() => {
  const film = window.__film = { origin: performance.timeOrigin, moves: [], events: {}, pets: null };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, timing) {
    if (this.dataset && this.dataset.b === "mark") film.moves.push(performance.now());
    return animate.call(this, frames, timing);
  };
  for (const name of ["release", "done"]) document.addEventListener("aleef:boot-" + name, () => { film.events[name] = performance.now(); });
  const look = () => {
    const hero = document.querySelector(".lz-hero-b");
    if (hero && !hero.querySelector(".el-bone") && hero.querySelector(".lz-hero-b__ring")) film.pets = performance.now();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
})()`;

const closing = [], results = [];
fs.mkdirSync(OUT, { recursive: true });
try {
  closing.push(await startUpstream({ cmd: ["node", "preview/fake-supabase.mjs", "live", "{port}"], port: FAKE }));
  const api = await startFaultProxy({ port: API, upstream: "http://127.0.0.1:" + FAKE });
  closing.push(api);
  const browser = await launch({ port: BROWSER, profileDir: path.join(OUT, "profile") });
  closing.push(browser);
  const send = async (method, route, body) => {
    const answer = await fetch(api.origin + route, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (!answer.ok) throw new Error(method + " " + route + ": " + answer.status);
  };
  const isOver = "window.__film && window.__film.events.done !== undefined && window.__film.pets !== null";

  for (const [engine, dir] of Object.entries(BUNDLES)) {
    const site = await startStatic({ dir, port: SITE });
    try {
      for (const [turn, delay] of [["warm", 0], ...DELAYS.map((one) => ["kept", one])]) {
        await send("DELETE", "/__dev/fault");
        await send("POST", "/__dev/reset", {});
        const session = await sessionFor(api.origin, PERSON);
        await setProfileLanguage(api.origin, session, "en");
        if (delay) for (const match of LATE) await send("POST", "/__dev/fault", { match, delayMs: delay, times: 9 });
        const page = await browser.open(), frames = [];
        await page.viewport(...SIZE);
        await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
        await page.init(seedScript(api.origin, session));
        await page.init('localStorage.setItem("notification_permission_asked", "true"); localStorage.setItem("app_language", "en"); localStorage.setItem("theme", "light")');
        await page.init(WATCH);
        await page.send("Page.bringToFront");
        let isOn = true;
        page.on(({ method, params }) => {
          if (!isOn || method !== "Page.screencastFrame") return;
          frames.push({ at: params.metadata.timestamp * 1000, data: params.data });
          page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch((error) => console.error(engine, delay, error.message));
        });
        await page.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: SIZE[0], maxHeight: SIZE[1], everyNthFrame: 1 });
        await page.goto(site.origin + HOME);
        await page.waitFor(isOver, 40_000);
        await sleep(AFTER);
        const film = JSON.parse(await page.eval("JSON.stringify(window.__film)"));
        isOn = false;
        await page.close();
        if (turn === "warm") continue;
        const begins = film.moves[0], since = (time) => Math.round(time - begins);
        const folder = path.join(OUT, engine + "-" + delay);
        fs.mkdirSync(folder, { recursive: true });
        frames.forEach((frame, i) => fs.writeFileSync(path.join(folder, String(i).padStart(4, "0") + "_" + since(frame.at - film.origin) + ".jpg"), Buffer.from(frame.data, "base64")));
        const shown = since(film.events.release), pets = Math.max(shown, since(film.pets));
        const result = { engine, ready: delay, shown, pets, done: Math.max(pets, since(film.events.done)), frames: frames.length };
        result.faults = [
          film.moves.length < 2 && "the film does not play",
          engine === "now" && pets - shown > 60 && "the page shows " + (pets - shown) + " ms before the pets, so this is not today's way",
          engine === "next" && delay === 5000 && pets - shown < 1000 && "the page waits for the pets, so this is not the new way",
        ].filter(Boolean);
        results.push(result);
        console.log(JSON.stringify(result));
      }
    } finally { await site.close(); }
  }
} finally {
  fs.writeFileSync(path.join(OUT, "versus.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
process.exitCode = results.length === DELAYS.length * 2 && results.every(({ faults }) => faults.length === 0) ? 0 : 1;
