import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = [process.argv[2], process.argv[3]].map((dir) => path.resolve(dir));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./ci/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage } = await import(new URL("login.mjs", SUITE));
const { attach, launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZES = [[390, 844], [1440, 900]];
const DASHBOARD = "/app/dashboard", PETS = "/app/pets";
const LIMIT = { shown: 60, faded: 300, turnedTo: 400 };
const HIDDEN_FOR = 6000;
const PLANT = process.argv.includes("--plant");
const BROKEN = /^(reload|link-same-tab|background-tab)-/;
const OLD_RULES = 'sessionStorage.removeItem("aleef_start_film"); Object.defineProperty(document, "hidden", { configurable: true, get: () => false })';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const WATCH = `(() => {
  const film = window.__film = { origin: performance.timeOrigin, hidden: document.hidden, kept: sessionStorage.getItem("aleef_start_film"), moves: [], events: [] };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, timing) {
    const animation = animate.call(this, frames, timing);
    if (this.dataset && this.dataset.b === "mark") {
      const move = { made: performance.now(), length: timing.duration };
      film.moves.push(move);
      animation.finished.then(() => { move.end = performance.now(); }, () => { move.cut = performance.now(); });
    }
    return animation;
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && film.turnedTo === undefined) film.turnedTo = performance.now(); });
  for (const name of ["release", "done"]) document.addEventListener("aleef:boot-" + name, () => {
    film.events.push([name, performance.now()]);
    if (name === "release") { film.landedAt = location.pathname; const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2); film.touch = top && top.closest("#boot") ? "film" : "page"; }
  });
  let layer;
  Object.defineProperty(window, "aleefBoot", { configurable: true, get: () => layer, set: (value) => {
    layer = value;
    const end = value.end;
    value.end = (measure) => { film.appReady ??= performance.now(); return end(measure); };
  } });
})()`;

const isOver = "window.__film && window.__film.events.some(([name]) => name === 'done')";
const filmOf = async (page) => { await page.waitFor(isOver, 40_000); await sleep(700); return JSON.parse(await page.eval("JSON.stringify(window.__film)")); };

async function cast(page, name, [width, height], act) {
  const dir = path.join(OUT, name), frames = [];
  fs.mkdirSync(dir, { recursive: true });
  let isOn = true;
  page.on(({ method, params }) => {
    if (!isOn || method !== "Page.screencastFrame") return;
    frames.push({ at: params.metadata.timestamp * 1000, data: params.data });
    page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch((error) => console.error(name, error.message));
  });
  const start = () => page.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
  await act(start);
  const film = await filmOf(page);
  isOn = false;
  await page.send("Page.stopScreencast");
  const since = film.turnedTo ?? 0;
  for (const [i, frame] of frames.splice(0).entries()) fs.writeFileSync(path.join(dir, String(i).padStart(4, "0") + "_" + Math.round(frame.at - film.origin - since) + ".jpg"), Buffer.from(frame.data, "base64"));
  return film;
}

function faultsOf(film, wants) {
  const at = (name) => film.events.find(([event]) => event === name)[1];
  const shown = Math.round(at("release") - film.appReady), faded = Math.round(at("done") - at("release"));
  const isFilm = film.moves.length > 0;
  if (wants.film) return [
    !isFilm && "the film does not play",
    isFilm && film.moves.length < 2 && "the mark never lands",
    film.hidden && "the tab was not in front",
  ].filter(Boolean);
  return [
    isFilm && `the film plays, ${film.moves.length} movements of the mark`,
    !isFilm && shown > LIMIT.shown && `the page is shown ${shown} ms after it is ready, limit ${LIMIT.shown}`,
    !isFilm && faded > LIMIT.faded && `the mark takes ${faded} ms to fade, limit ${LIMIT.faded}`,
    film.touch !== "page" && "a touch would meet the film, not the page",
    wants.unseen && !film.hidden && "NOT TESTED: the background tab was never hidden",
    wants.unseen && film.hidden && at("done") - film.turnedTo > LIMIT.turnedTo && `the page is free ${Math.round(at("done") - film.turnedTo)} ms after the tab is turned to, limit ${LIMIT.turnedTo}`,
  ].filter(Boolean);
}

const closing = [], results = [];
fs.mkdirSync(OUT, { recursive: true });
try {
  closing.push(await startUpstream({ cmd: ["node", "--import", HOOK, "preview/fake-supabase.mjs", "clinic", "{port}"], port: FAKE }));
  const api = await startFaultProxy({ port: API, upstream: `http://127.0.0.1:${FAKE}` });
  closing.push(api);
  const site = await startStatic({ dir: DIST, port: SITE });
  closing.push(site);
  const browser = await launch({ port: BROWSER, profileDir: path.join(OUT, "profile") });
  closing.push(browser);
  const session = await sessionFor(api.origin, "owner");
  await setProfileLanguage(api.origin, session, "en");

  const prepare = async (page, size) => {
    await page.viewport(...size);
    await page.init(seedScript(api.origin, session));
    await page.init('localStorage.setItem("permissions_asked", "true"); localStorage.setItem("i18nextLng", "en"); localStorage.setItem("theme", "light")');
    await page.init(WATCH);
    if (PLANT) await page.init(OLD_RULES);
    return page;
  };
  const inBackground = async () => {
    const { id } = await (await fetch(browser.endpoint + "/json/new?about:blank", { method: "PUT", signal: AbortSignal.timeout(10_000) })).json();
    const target = (await (await fetch(browser.endpoint + "/json/list", { signal: AbortSignal.timeout(10_000) })).json()).find((one) => one.id === id);
    const page = await attach(target.webSocketDebuggerUrl);
    return { ...page, close: async () => { await page.close(); await fetch(browser.endpoint + "/json/close/" + id, { signal: AbortSignal.timeout(5000) }); } };
  };
  const note = (name, film, wants) => {
    const from = film.turnedTo ?? 0, at = (time) => (time === undefined ? null : Math.round(time - from));
    const result = { name, faults: faultsOf(film, wants), hiddenAtLoad: film.hidden, keptBefore: film.kept, movements: film.moves.length, cut: film.moves.filter((move) => move.cut !== undefined).length, appReady: at(film.appReady), release: at(film.events[0][1]), done: at(film.events.at(-1)[1]), touch: film.touch, landedAt: film.landedAt };
    results.push(result);
    console.log(JSON.stringify(result));
  };

  for (const size of SIZES) {
    const go = (page, to) => async (start) => { await page.eval("window.__film = null; 1"); await start(); await page.goto(site.origin + to); };
    const first = await prepare(await browser.open(), size);
    await first.send("Page.bringToFront");
    note(`start-${size[0]}`, await cast(first, `start-${size[0]}`, size, go(first, DASHBOARD)), { film: true });
    note(`reload-${size[0]}`, await cast(first, `reload-${size[0]}`, size, async (start) => { await start(); await first.eval("window.__film = null; 1"); await first.send("Page.reload"); }), { film: false });
    note(`link-same-tab-${size[0]}`, await cast(first, `link-same-tab-${size[0]}`, size, go(first, PETS)), { film: false });

    const second = await prepare(await browser.open(), size);
    await second.send("Page.bringToFront");
    note(`new-tab-${size[0]}`, await cast(second, `new-tab-${size[0]}`, size, go(second, DASHBOARD)), { film: true });

    const third = await prepare(await inBackground(), size);
    await second.send("Page.bringToFront");
    await third.goto(site.origin + DASHBOARD);
    await sleep(HIDDEN_FOR);
    note(`background-tab-${size[0]}`, await cast(third, `background-tab-${size[0]}`, size, async (start) => { await third.send("Page.bringToFront"); await start(); }), { film: false, unseen: true });
    for (const page of [first, second, third]) await page.close();
  }
} finally {
  fs.writeFileSync(path.join(OUT, "again.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
process.exitCode = results.length === SIZES.length * 5 && results.every(({ name, faults }) => (faults.length > 0) === (PLANT && BROKEN.test(name))) ? 0 : 1;
