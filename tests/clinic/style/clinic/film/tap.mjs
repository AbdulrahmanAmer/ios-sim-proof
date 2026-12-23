import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = process.argv.slice(2, 4).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./style/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZE = [390, 844], HOME = "/app/dashboard", AFTER = 1800, INTO_LANDING = [0, 150, 350];
const TARGET = ".dk-headpiece a, .dk-headpiece button";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const WATCH = `(() => {
  const film = window.__film = { origin: performance.timeOrigin, moves: [], events: {}, presses: [] };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, timing) {
    if (this.dataset && this.dataset.b === "mark") film.moves.push(performance.now());
    return animate.call(this, frames, timing);
  };
  for (const name of ["release", "done"]) document.addEventListener("aleef:boot-" + name, () => { film.events[name] = performance.now(); });
  addEventListener("click", (event) => { film.presses.push({ at: performance.now(), on: (event.target.closest("a, button") || event.target).textContent.trim().slice(0, 40) }); }, true);
  addEventListener("pointerdown", (event) => {
    const ring = document.createElement("div");
    ring.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:5px solid #e8590c;left:" + event.clientX + "px;top:" + event.clientY + "px";
    document.documentElement.append(ring);
  }, true);
})()`;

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
  await setProfileLanguage(api.origin, session, "en");

  const open = async () => {
    const page = await browser.open();
    await page.viewport(...SIZE);
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await page.init(seedScript(api.origin, session));
    await page.init('localStorage.setItem("permissions_asked", "true"); localStorage.setItem("i18nextLng", "en"); localStorage.setItem("theme", "light")');
    await page.init(WATCH);
    await page.send("Page.bringToFront");
    return page;
  };
  const isOver = "window.__film && window.__film.events.done !== undefined";

  const warm = await open();
  await warm.goto(site.origin + HOME);
  await warm.waitFor(isOver, 40_000);
  await warm.close();

  for (const after of INTO_LANDING) {
    const page = await open(), frames = [];
    let isOn = true;
    page.on(({ method, params }) => {
      if (!isOn || method !== "Page.screencastFrame") return;
      frames.push({ at: params.metadata.timestamp * 1000, data: params.data });
      page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch((error) => console.error(after, error.message));
    });
    await page.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: SIZE[0], maxHeight: SIZE[1], everyNthFrame: 1 });
    await page.goto(site.origin + HOME);
    await page.waitFor("window.__film && window.__film.moves.length >= 2", 40_000);
    await sleep(after);
    const spot = await page.eval(`(() => { const one = document.querySelector(${JSON.stringify(TARGET)}); if (!one) return null; const box = one.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2, words: one.textContent.trim().slice(0, 40), filmOver: window.__film.events.done !== undefined, at: performance.now() }; })()`);
    if (spot) {
      await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: spot.x, y: spot.y }] });
      await sleep(60);
      await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await sleep(AFTER);
    const film = JSON.parse(await page.eval("JSON.stringify(window.__film)"));
    const where = await page.eval("location.pathname + location.search");
    isOn = false;
    await page.close();
    const begins = film.moves[0], since = (time) => Math.round(time - begins);
    const dir = path.join(OUT, "tap-" + after);
    fs.mkdirSync(dir, { recursive: true });
    frames.forEach((frame, i) => fs.writeFileSync(path.join(dir, String(i).padStart(4, "0") + "_" + Math.round(frame.at - film.origin - begins) + ".jpg"), Buffer.from(frame.data, "base64")));
    const result = {
      tapAfterLandingStart: after, tappedAt: spot && since(spot.at), tapped: spot?.words, filmWasOver: spot?.filmOver, lands: since(film.moves[1]), done: film.events.done && since(film.events.done),
      pressed: film.presses.map((press) => ({ at: since(press.at), on: press.on })), endsOn: where, frames: frames.length,
    };
    result.faults = [!spot && "NOT TESTED: nothing to tap", spot && film.presses.length === 0 && "the tap reached nothing", spot && film.presses.length > 0 && where === HOME && "the press opened nothing"].filter(Boolean);
    results.push(result);
    console.log(JSON.stringify(result));
  }
} finally {
  fs.writeFileSync(path.join(OUT, "tap.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
process.exitCode = results.some((one) => one.faults.length) || results.length !== INTO_LANDING.length ? 1 : 0;
