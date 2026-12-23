import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT, NOW, NEXT] = process.argv.slice(2, 6).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./ci/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZE = [390, 844], HOME = "/app/dashboard", READY = [300, 600, 1500, 2000], ANIMALS_ARE_IN = 1130, AT_ONCE = 80, READY_WITHIN = 40, AFTER = 900;
const ENGINES = { now: fs.readFileSync(NOW), next: fs.readFileSync(NEXT) };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const watch = (ready) => `(() => {
  const film = window.__film = { origin: performance.timeOrigin, moves: [], events: {} };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, timing) {
    if (this.dataset && this.dataset.b === "mark") film.moves.push(performance.now());
    return animate.call(this, frames, timing);
  };
  for (const name of ["release", "done"]) document.addEventListener("aleef:boot-" + name, () => { film.events[name] = performance.now(); });
  let layer;
  Object.defineProperty(window, "aleefBoot", { configurable: true, get: () => layer, set: (value) => {
    layer = value;
    const end = value.end;
    value.end = (measure) => new Promise((resolve) => {
      film.appReady ??= performance.now();
      const look = () => {
        if (film.moves.length === 0) return requestAnimationFrame(look);
        setTimeout(() => { film.told = performance.now(); resolve(end(measure)); }, Math.max(0, film.moves[0] + ${ready} - performance.now()));
      };
      look();
    });
  } });
})()`;

const closing = [], results = [];
const engineFile = path.join(DIST, "boot/boot.js"), engineBefore = fs.readFileSync(engineFile);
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
  await setProfileLanguage(api.origin, session, "en");

  const open = async (ready) => {
    const page = await browser.open();
    await page.viewport(...SIZE);
    await page.init(seedScript(api.origin, session));
    await page.init('localStorage.setItem("permissions_asked", "true"); localStorage.setItem("i18nextLng", "en"); localStorage.setItem("theme", "light")');
    await page.init(watch(ready));
    await page.send("Page.bringToFront");
    return page;
  };
  const isOver = "window.__film && window.__film.events.done !== undefined";
  for (const [engine, code] of Object.entries(ENGINES)) {
    fs.writeFileSync(engineFile, code);
    const warm = await open(0);
    await warm.goto(site.origin + HOME);
    await warm.waitFor(isOver, 40_000);
    await warm.close();
    for (const ready of READY) {
      const page = await open(ready), frames = [];
      let isOn = true;
      page.on(({ method, params }) => {
        if (!isOn || method !== "Page.screencastFrame") return;
        frames.push({ at: params.metadata.timestamp * 1000, data: params.data });
        page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch((error) => console.error(engine, ready, error.message));
      });
      await page.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: SIZE[0], maxHeight: SIZE[1], everyNthFrame: 1 });
      await page.goto(site.origin + HOME);
      await page.waitFor(isOver, 40_000);
      await sleep(AFTER);
      const film = JSON.parse(await page.eval("JSON.stringify(window.__film)"));
      isOn = false;
      await page.close();
      const begins = film.moves[0], since = (time) => Math.round(time - begins);
      const shots = frames.map((frame) => ({ at: Math.round(frame.at - film.origin - begins), data: frame.data }));
      const dir = path.join(OUT, engine + "-" + ready);
      fs.mkdirSync(dir, { recursive: true });
      shots.forEach((shot, i) => fs.writeFileSync(path.join(dir, String(i).padStart(4, "0") + "_" + shot.at + ".jpg"), Buffer.from(shot.data, "base64")));
      const inFilm = shots.filter(({ at }) => at >= 0 && at <= since(film.events.done));
      const result = {
        engine, ready, appReady: since(film.appReady), told: since(film.told), lands: since(film.moves[1]), shown: since(film.events.release), done: since(film.events.done),
        waits: since(film.moves[1]) - since(film.told), frames: inFilm.length, longestGap: Math.max(...inFilm.slice(1).map((shot, i) => shot.at - inFilm[i].at)),
      };
      result.faults = [result.appReady > ready + READY_WITHIN && "NOT TESTED: the app itself was ready only at " + result.appReady + " ms", engine === "next" && result.waits > Math.max(0, ANIMALS_ARE_IN - ready) + AT_ONCE && "the landing waits " + result.waits + " ms",
        engine === "next" && result.lands < ANIMALS_ARE_IN - 5 && "the logo leaves at " + result.lands + " ms, before the animals are in"].filter(Boolean);
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }
} finally {
  fs.writeFileSync(engineFile, engineBefore);
  fs.writeFileSync(path.join(OUT, "versus.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
process.exitCode = results.length === READY.length * 2 && results.every(({ faults }) => faults.length === 0) ? 0 : 1;
