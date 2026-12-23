import fs from "node:fs";
import path from "node:path";
import { startFaultProxy, startStatic, startUpstream } from "../../style/swarm/tools/suite/fake.mjs";
import { seedScript, sessionFor, setProfileLanguage } from "../../style/swarm/tools/suite/login.mjs";
import { launch } from "../../style/swarm/tools/suite/drivers/cdp.mjs";

const [input, when, where] = process.env.MODE.split("-");
const width = input === "touch" ? 390 : 1024, height = input === "touch" ? 844 : 900, STARTS = 12, HOLD = 80;
const out = path.resolve("proof/save");
const suite = JSON.parse(fs.readFileSync("tests/style/swarm/tools/apps/aleef-user-app.suite.json", "utf8"));
fs.mkdirSync(out, { recursive: true });
const probe = `(() => {
  const seen = window.__press = { events: [], sent: 0, released: null, done: null };
  const key = () => document.querySelector('form button[type=submit]');
  const name = (e) => !e.closest ? e.nodeName : e.closest('#boot') ? 'START FILM' : e.closest('button') ? 'button ' + (e.closest('button') === key() ? 'SAVE' : e.closest('button').innerText.slice(0, 20)) : e.nodeName.toLowerCase();
  for (const kind of ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'pointerup', 'mouseup', 'pointercancel', 'touchcancel', 'click']) document.addEventListener(kind, (e) => { const r = key()?.getBoundingClientRect(), p = e.changedTouches?.[0] ?? e; seen.events.push({ kind, at: Math.round(performance.now()), on: name(e.target), x: Math.round(p.clientX), y: +p.clientY.toFixed(1), save: r ? [Math.round(r.left), +r.top.toFixed(1), Math.round(r.right), +r.bottom.toFixed(1)] : null }); }, { capture: true, passive: true });
  document.addEventListener('aleef:boot-release', () => { seen.released ??= Math.round(performance.now()); });
  document.addEventListener('aleef:boot-done', () => { seen.done ??= Math.round(performance.now()); });
  const real = window.fetch; window.fetch = (input, init) => { if (String(input?.url ?? input).includes('upsert_profile')) seen.sent++; return real(input, init); };
})()`;
const FILM = "THE FILM TAKES THE PRESS", LEFT = "THE KEY LEAVES THE POINTER";
const EXPECTED = when === "film" ? FILM : process.env.MODE === "mouse-settled-top" ? LEFT : "pressed";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const judge = (events) => {
  const down = events.find((e) => e.kind === "pointerdown"), up = events.find((e) => e.kind === "pointerup"), cancel = events.find((e) => /cancel/.test(e.kind)), click = events.find((e) => e.kind === "click");
  if (!down) return "NOTHING ARRIVES";
  if (down.on !== "button SAVE") return down.on === "START FILM" ? FILM : "ELSEWHERE: " + down.on;
  if (click?.on === "button SAVE") return "pressed";
  if (up?.on === "form" && up.y < up.save[1]) return LEFT;
  return "APP FAULT: down on Save, " + (cancel ? "cancelled" : "up on " + (up?.on ?? "nothing")) + ", click " + (click?.on ?? "none");
};
const rows = [];
const upstream = await startUpstream({ cmd: suite.fake.cmd, port: 30561, health: suite.fake.health });
const proxy = await startFaultProxy({ port: 9100, upstream: upstream.origin });
const site = await startStatic({ dir: "www", port: 9101 });
try {
  for (let round = 1; round <= STARTS; round++) {
    const profileDir = path.join(out, "profile-" + round), browser = await launch({ port: 9567, profileDir, width, height });
    try {
      const page = await browser.open();
      await page.viewport(width, height);
      if (input === "touch") await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      const session = await sessionFor(proxy.origin, "dina");
      await setProfileLanguage(upstream.origin, session, "en");
      await page.init(seedScript(proxy.origin, session));
      await page.init("try { localStorage.setItem('" + suite.langKey + "', 'en'); } catch (e) {}");
      await page.init(probe);
      await page.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.goto(site.origin + "/owner/profile/edit");
      await page.waitFor("!!document.querySelector('form button[type=submit]')", 20000);
      if (when === "film") await page.waitFor("!!document.getElementById('boot')", 1).catch(() => {});
      if (when === "release") await page.waitFor("window.__press.released !== null", 20000);
      if (when === "settled") await page.settle(20000, 800, suite.ready);
      const place = await page.eval("(() => { const b = document.querySelector('form button[type=submit]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, top: r.top, bottom: r.bottom, at: Math.round(performance.now()) }; })()");
      const y = where === "top" ? place.top + 2 : where === "bottom" ? place.bottom - 2 : (place.top + place.bottom) / 2;
      if (input === "touch") {
        await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: place.x, y }] });
        await wait(HOLD);
        await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, x: place.x, y, button: "left", clickCount: 1 });
        if (type === "mousePressed") await wait(HOLD);
      }
      await wait(2500);
      const seen = await page.eval("window.__press"), verdict = judge(seen.events), down = seen.events.find((e) => e.kind === "pointerdown");
      const moved = down?.save ? +(down.save[1] - place.top).toFixed(1) : null;
      rows.push({ mode: process.env.MODE, round, verdict, moved, aimed: [Math.round(place.x), +y.toFixed(1), place.at], ...seen });
      console.log("START " + process.env.MODE + " " + round + "  " + verdict + "; saves sent " + seen.sent + "; Save moved " + moved + " px between aiming and press; film released " + seen.released + ", gone " + seen.done);
      for (const e of seen.events.slice(0, 9)) console.log("      " + e.at + " " + e.kind + " on " + e.on + " at " + e.x + "," + e.y + "  Save " + JSON.stringify(e.save));
      await page.close();
    } finally { await browser.close(); fs.rmSync(profileDir, { recursive: true, force: true }); }
  }
} finally { for (const part of [site, proxy, upstream]) await part.close(); }
fs.writeFileSync(path.join(out, process.env.MODE + ".json"), JSON.stringify(rows, null, 1));
const count = {}; for (const r of rows) count[r.verdict] = (count[r.verdict] ?? 0) + 1;
console.log("SUM " + process.env.MODE + " " + JSON.stringify(count));
const right = rows.length === STARTS && rows.every((r) => r.verdict === EXPECTED && r.sent === (EXPECTED === "pressed" ? 1 : 0));
console.log((right ? "ok   " : "RED  ") + process.env.MODE + ": expected " + EXPECTED);
process.exit(right ? 0 : 1);
