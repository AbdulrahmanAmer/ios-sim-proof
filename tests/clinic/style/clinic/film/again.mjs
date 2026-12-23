import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = [process.argv[2], process.argv[3]].map((dir) => path.resolve(dir));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./ci/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage, signedOutScript } = await import(new URL("login.mjs", SUITE));
const { attach, launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const SIZES = [[390, 844], [1440, 900]];
const DASHBOARD = "/app/dashboard", PETS = "/app/pets";
const LIMIT = { shown: 60, faded: 300, turnedTo: 400 };
const HIDDEN_FOR = 6000;
const PLANT = process.argv.includes("--plant"), LATE = process.argv.includes("--late"), LANDINGS = LATE || process.argv.includes("--landings");
const DELAYS = [1500, 5000], DAY = "get_clinic_appointments", ARRIVAL = 900, JUMP_LIMIT = 24;
const COLOUR_LIMIT = 30, EDGE = 10, BAR = 90;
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
    if (name === "release") { film.landedAt = location.pathname; film.hero = document.querySelector(".dk-headpiece")?.className ?? null; film.places = placesNow();  film.cards = [...document.querySelectorAll("#boot .cd")].map((card) => { const { left, top, right, bottom } = card.getBoundingClientRect(); return [left, top, right, bottom]; }); const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2); film.touch = top && top.closest("#boot") ? "film" : "page"; }
  });
  const placesNow = () => Object.fromEntries([...document.querySelectorAll("[data-boot-land]")].map((card) => { const { top, height } = card.getBoundingClientRect(); return [card.classList[0], [Math.round(top + scrollY), Math.round(height)]]; }));
  window.__placesNow = placesNow;
  film.arrived = null;
  document.addEventListener("aleef:boot-release", () => {
    const look = () => { const hero = document.querySelector(".dk-headpiece"); if (hero && !hero.classList.contains("is-loading")) film.arrived = performance.now(); else requestAnimationFrame(look); };
    look();
  });
  film.fade = [];
  document.addEventListener("aleef:boot-release", () => {
    const boot = document.getElementById("boot");
    const look = () => { if (!boot.isConnected) return; film.fade.push(+getComputedStyle(boot).opacity); requestAnimationFrame(look); };
    look();
  });
  let layer;
  Object.defineProperty(window, "aleefBoot", { configurable: true, get: () => layer, set: (value) => {
    layer = value;
    const end = value.end;
    value.end = (measure) => { film.appReady ??= performance.now(); return end(${PLANT && LANDINGS ? "() => { const plan = measure(); (plan.cards ?? []).forEach((card) => { card.colour = 'rgba(0, 0, 0, 0)'; }); return plan; }" : "() => { film.heroMeasured = document.querySelector('.dk-headpiece')?.className ?? null; return measure(); }"}); };
  } });
})()`;

const isOver = "window.__film && window.__film.events.some(([name]) => name === 'done')";
const filmOf = async (page, isDashboard) => {
  await page.waitFor(isOver, 40_000);
  if (isDashboard) await page.waitFor("window.__film.arrived !== null", 15_000);
  await sleep(ARRIVAL);
  return JSON.parse(await page.eval("JSON.stringify({ ...window.__film, heroAfter: document.querySelector('.dk-headpiece')?.className ?? null, placesAfter: window.__placesNow() })"));
};

async function cast(page, name, [width, height], act, isDashboard = false) {
  const frames = [];
  let isOn = true;
  page.on(({ method, params }) => {
    if (!isOn || method !== "Page.screencastFrame") return;
    frames.push({ at: params.metadata.timestamp * 1000, data: params.data });
    page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch((error) => console.error(name, error.message));
  });
  const start = () => page.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
  await act(start);
  const film = await filmOf(page, isDashboard);
  isOn = false;
  await page.send("Page.stopScreencast");
  const since = film.turnedTo ?? 0;
  return { film, shots: frames.splice(0).map((frame) => ({ at: Math.round(frame.at - film.origin - since), data: frame.data })) };
}

function save(name, shots) {
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [i, shot] of shots.entries()) fs.writeFileSync(path.join(dir, String(i).padStart(4, "0") + "_" + shot.at + ".jpg"), Buffer.from(shot.data, "base64"));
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
    !isFilm && film.fade.some((now, i) => i > 0 && now > film.fade[i - 1] + 0.05) && `the mark comes back while it fades: ${film.fade.map((one) => one.toFixed(2)).join(" ")}`,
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

  const prepare = async (page, size, { signedIn = session, lang = "en", theme = "light" } = {}) => {
    await page.viewport(...size);
    await page.init(signedIn ? seedScript(api.origin, signedIn) : signedOutScript(api.origin));
    await page.init(`localStorage.setItem("permissions_asked", "true"); localStorage.setItem("i18nextLng", "${lang}"); localStorage.setItem("theme", "${theme}")`);
    await page.init(WATCH);
    if (PLANT && !LANDINGS) await page.init(OLD_RULES);
    return page;
  };
  let eyes = null;
  const inBackground = async () => {
    const { id } = await (await fetch(browser.endpoint + "/json/new?about:blank", { method: "PUT", signal: AbortSignal.timeout(10_000) })).json();
    const target = (await (await fetch(browser.endpoint + "/json/list", { signal: AbortSignal.timeout(10_000) })).json()).find((one) => one.id === id);
    const page = await attach(target.webSocketDebuggerUrl);
    return { ...page, close: async () => { await page.close(); await fetch(browser.endpoint + "/json/close/" + id, { signal: AbortSignal.timeout(5000) }); } };
  };
  const note = async (name, { film, shots }, wants) => {
    save(name, shots);
    const back = wants.film ? null : await comesBack(eyes, { film, shots }, wants.size);
    const from = film.turnedTo ?? 0, at = (time) => (time === undefined ? null : Math.round(time - from));
    const result = { name, faults: [...faultsOf(film, wants), back].filter(Boolean), hiddenAtLoad: film.hidden, keptBefore: film.kept, movements: film.moves.length, cut: film.moves.filter((move) => move.cut !== undefined).length, appReady: at(film.appReady), release: at(film.events[0][1]), done: at(film.events.at(-1)[1]), touch: film.touch, landedAt: film.landedAt };
    results.push(result);
    console.log(JSON.stringify(result));
  };

  const send = async (method, route, body) => {
    const answer = await fetch(api.origin + route, { method, headers: { "content-type": "application/json", prefer: "return=representation" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${method} ${route}: ${answer.status} ${text.slice(0, 200)}`);
    return text;
  };
  const change = async (route, body) => { if ((await send("PATCH", "/rest/v1/" + route, body)).length < 5) throw new Error("no row changed: " + route); };
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Cairo" }), weekday = new Date().toLocaleDateString("en-US", { timeZone: "Africa/Cairo", weekday: "short" });
  const DAYS = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
  const opened = (days) => change("clinics?id=eq.c1111111-1111-4111-8111-111111111111", { working_days: days.join(", "), working_hours: days.map((day) => day + " 24h").join(", ") });
  const visits = (status) => change("_appts?appointment_date=eq." + today, { status });
  const soon = JSON.stringify(JSON.stringify({ required: true, allowed: false, active: true, can_manage: false, settings: { mode: "coming_soon", countdown_target: "2027-01-01T00:00:00+02:00" } }));
  const STATES = [
    { name: "visit", as: "owner", path: DASHBOARD, hero: /\bat-/ },
    { name: "free", as: "owner", path: DASHBOARD, hero: /\bis-free\b/, before: async () => { await visits("cancelled"); await opened(DAYS); } },
    { name: "closed", as: "owner", path: DASHBOARD, hero: /\bis-shut\b/, before: async () => { await visits("cancelled"); await opened(DAYS.filter((day) => day !== weekday)); } },
    { name: "over", as: "owner", path: DASHBOARD, hero: /\bis-over\b/, before: () => visits("completed") },
    { name: "signin", path: "/auth/signin" },
    { name: "soon", path: "/get-started", init: `(() => { const real = window.fetch; window.fetch = (to, ...rest) => String(to?.url ?? to).includes("aleef_prelaunch_status") ? Promise.resolve(new Response(${soon}, { status: 200, headers: { "content-type": "application/json" } })) : real(to, ...rest); })()` },
    { name: "branches", as: "twoClinics", path: "/select-clinic" },
  ];
  const coloursOf = async (table, shot, size, points) => JSON.parse(await table.eval(`(async () => {
    const picture = await createImageBitmap(await (await fetch("data:image/jpeg;base64,${shot.data}")).blob());
    const canvas = new OffscreenCanvas(picture.width, picture.height), ink = canvas.getContext("2d");
    ink.drawImage(picture, 0, 0);
    return JSON.stringify(${JSON.stringify(points)}.map(([x, y]) => [...ink.getImageData(Math.round(x * picture.width / ${size[0]}), Math.round(y * picture.height / ${size[1]}), 1, 1).data].slice(0, 3)));
  })()`));
  const edgeOf = ([left, top, right, bottom], [width, height]) => {
    const low = Math.min(bottom, height - (width < 600 ? BAR : 0)), steps = Array.from({ length: 12 }, (_, i) => 0.2 + i * 0.05);
    return steps.flatMap((share) => [[left + EDGE, top + (low - top) * share], [right - EDGE, top + (low - top) * share], [left + (right - left) * share, top + EDGE]]);
  };
  const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

  const comesBack = async (table, { film, shots }, size) => {
    const since = film.turnedTo ?? 0, [release, done] = [film.events[0][1] - since, film.events.at(-1)[1] - since];
    const first = shots.findLast(({ at }) => at <= release) ?? shots[0], fading = shots.filter(({ at }) => at >= first.at && at <= done + 40);
    const points = Array.from({ length: 64 }, (_, i) => [size[0] * (0.06 + 0.125 * (i % 8)), size[1] * (0.05 + 0.1 * Math.floor(i / 8))]);
    const [ground, page] = [await coloursOf(table, first, size, points), await coloursOf(table, shots.at(-1), size, points)];
    const apart = (a, b) => Math.max(...a.map((value, channel) => Math.abs(value - b[channel])));
    const telling = points.map((_, i) => i).filter((i) => apart(ground[i], page[i]) > 60);
    const seen = [];
    for (const shot of fading) { const now = await coloursOf(table, shot, size, points); seen.push(middle(telling.map((i) => apart(now[i], ground[i]) / apart(page[i], ground[i])))); }
    if (telling.length < 4) return "NOT TESTED: the page looks like the ground";
    return seen.some((now, i) => i > 0 && now < Math.max(...seen.slice(0, i)) - 0.06) && `the mark comes back while it fades, page seen: ${seen.map((one) => one.toFixed(2)).join(" ")}`;
  };

  const landing = async (table, state, lang, theme, size, delay = 0) => {
    const name = ["land", state.name, lang, theme, size[0], ...(delay ? [delay] : [])].join("-");
    await send("POST", "/__dev/reset", {});
    const signedIn = state.as ? await sessionFor(api.origin, state.as) : null;
    if (signedIn) await setProfileLanguage(api.origin, signedIn, lang);
    if (state.before) await state.before();
    await send("DELETE", "/__dev/fault");
    if (delay) await send("POST", "/__dev/fault", { match: DAY, delayMs: delay, times: 9 });
    const page = await prepare(await browser.open(), size, { signedIn, lang, theme });
    if (state.init) await page.init(state.init);
    await page.send("Page.bringToFront");
    const { film, shots } = await cast(page, name, size, async (start) => { await start(); await page.goto(site.origin + state.path); }, !!state.hero);
    await page.close();
    const release = film.events[0][1], done = film.events.at(-1)[1], shotAt = (time) => shots.filter(({ at }) => at <= time).at(-1);
    const wasLoading = /is-loading/.test(film.heroMeasured ?? ""), stoodLoading = wasLoading && film.arrived - 20 > done;
    const before = shotAt(release), after = stoodLoading ? shotAt(film.arrived - 20) : shots.at(-1);
    const steps = [-300, -150, 0, 60, 120, 180].map((step) => release + step).concat(state.hero ? [-20, 40, 100, 160, 240, 340].map((step) => film.arrived + step) : []).sort((a, b) => a - b);
    save(name, [...new Set(steps.map(shotAt).concat(shots.at(-1)).filter(Boolean))]);
    const moved = Object.entries(film.places ?? {}).flatMap(([place, [top, height]]) => { const [topAfter, heightAfter] = film.placesAfter[place] ?? [top, height]; return Math.abs(topAfter - top) > JUMP_LIMIT || Math.abs(heightAfter - height) > JUMP_LIMIT ? [`${place} jumps: top ${top} to ${topAfter}, height ${height} to ${heightAfter}, limit ${JUMP_LIMIT}`] : []; });
    const colours = [];
    for (const card of wasLoading && !stoodLoading ? film.cards.slice(1) : film.cards) {
      const points = edgeOf(card, size), [arm, own] = [await coloursOf(table, before, size, points), await coloursOf(table, after, size, points)];
      colours.push({ arm: arm[0], own: own[0], apart: middle(arm.map((colour, i) => Math.max(...colour.map((value, channel) => Math.abs(value - own[i][channel]))))) });
    }
    const faults = [
      film.moves.length < 2 && "the film does not play",
      state.hero && !state.hero.test(film.heroAfter ?? "") && `NOT TESTED: the dashboard shows ${film.heroAfter}`,
      delay > 0 && !/is-loading/.test(film.hero ?? "") && "the film waits for the day",
      delay > 0 && film.arrived <= done && "NOT TESTED: the day came before the film was over",
      ...moved,
      state.hero && film.cards.length < 2 && `${film.cards.length} cards are landed on, not 2`,
      !state.hero && film.moves.length < 3 && "the mark does not land in the shield",
      ...colours.map(({ apart }, i) => apart > COLOUR_LIMIT && `arm ${i + 1} lands ${apart} away from the colour of its card, limit ${COLOUR_LIMIT}`),
    ].filter(Boolean);
    results.push({ name, faults, hasCards: !!state.hero, heroMeasured: film.heroMeasured, hero: film.hero, heroAfter: film.heroAfter, landedAt: film.landedAt, appReady: Math.round(film.appReady), release: Math.round(release), done: Math.round(done), arrived: film.arrived && Math.round(film.arrived), places: film.places, placesAfter: film.placesAfter, colours });
    console.log(JSON.stringify(results.at(-1)));
  };

  if (LATE) {
    const table = await browser.open();
    for (const state of STATES.filter(({ hero }) => hero)) for (const [lang, theme] of [["en", "light"], ["ar", "dark"]]) for (const size of SIZES) for (const delay of DELAYS) {
      try { await landing(table, state, lang, theme, size, delay); } catch (error) { results.push({ name: ["land", state.name, lang, theme, size[0], delay].join("-"), faults: ["CRASH " + String(error.message).slice(0, 300)], hasCards: false }); console.log(JSON.stringify(results.at(-1))); }
    }
  } else if (LANDINGS) {
    const table = await browser.open();
    for (const state of STATES) for (const lang of PLANT ? ["en"] : ["en", "ar"]) for (const theme of PLANT ? ["light"] : ["light", "dark"]) for (const size of SIZES) {
      try { await landing(table, state, lang, theme, size); } catch (error) { results.push({ name: ["land", state.name, lang, theme, size[0]].join("-"), faults: ["CRASH " + String(error.message).slice(0, 300)], hasCards: false }); console.log(JSON.stringify(results.at(-1))); }
    }
  } else for (const size of SIZES) {
    eyes ??= await browser.open();
    const go = (page, to) => async (start) => { await page.eval("window.__film = null; 1"); await start(); await page.goto(site.origin + to); };
    const first = await prepare(await browser.open(), size);
    await first.send("Page.bringToFront");
    await note(`start-${size[0]}`, await cast(first, `start-${size[0]}`, size, go(first, DASHBOARD)), { film: true });
    await note(`reload-${size[0]}`, await cast(first, `reload-${size[0]}`, size, async (start) => { await start(); await first.eval("window.__film = null; 1"); await first.send("Page.reload"); }), { film: false, size });
    await note(`link-same-tab-${size[0]}`, await cast(first, `link-same-tab-${size[0]}`, size, go(first, PETS)), { film: false, size });

    const second = await prepare(await browser.open(), size);
    await second.send("Page.bringToFront");
    await note(`new-tab-${size[0]}`, await cast(second, `new-tab-${size[0]}`, size, go(second, DASHBOARD)), { film: true });

    const third = await prepare(await inBackground(), size);
    await second.send("Page.bringToFront");
    await third.goto(site.origin + DASHBOARD);
    await sleep(HIDDEN_FOR);
    await note(`background-tab-${size[0]}`, await cast(third, `background-tab-${size[0]}`, size, async (start) => { await third.send("Page.bringToFront"); await start(); }), { film: false, unseen: true, size });
    for (const page of [first, second, third]) await page.close();
  }
} finally {
  fs.writeFileSync(path.join(OUT, "again.json"), JSON.stringify(results, null, 1));
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
}
const wanted = LATE ? 32 : LANDINGS ? (PLANT ? 14 : 56) : SIZES.length * 5;
process.exitCode = results.length === wanted && results.every(({ name, faults, hasCards }) => (faults.length > 0) === (PLANT && (LANDINGS ? hasCards : BROKEN.test(name)))) ? 0 : 1;
