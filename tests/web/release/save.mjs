import fs from "node:fs";
import path from "node:path";
import { startFaultProxy, startStatic, startUpstream } from "../../style/swarm/tools/suite/fake.mjs";
import { seedScript, sessionFor, setProfileLanguage } from "../../style/swarm/tools/suite/login.mjs";
import { launch } from "../../style/swarm/tools/suite/drivers/cdp.mjs";

const out = path.resolve("proof/save");
const suite = JSON.parse(fs.readFileSync("tests/style/swarm/tools/apps/aleef-user-app.suite.json", "utf8"));
fs.mkdirSync(out, { recursive: true });
const probe = `(() => {
  const seen = window.__save = { clicks: [], submits: 0, sent: [], filmGone: null, press: [], buttons: [], long: [] };
  const name = (e) => e.closest?.('#boot') ? 'start film' : e.closest?.('button')?.type === 'submit' ? 'Save' + (e.closest('button').disabled ? ' (disabled)' : '') : (e.outerHTML ?? e.nodeName).slice(0, 90);
  addEventListener('click', (e) => seen.clicks.push([Math.round(performance.now()), Math.round(e.clientX), Math.round(e.clientY), name(e.target), !!document.getElementById('boot')]), true);
  for (const kind of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel']) addEventListener(kind, (e) => { const b = e.target.closest?.('button'); if (kind === 'mousedown') seen.held = b; seen.press.push([kind, Math.round(performance.now()), Math.round(e.timeStamp), Math.round(e.clientX), Math.round(e.clientY), name(e.target), seen.held ? seen.held.isConnected : null]); }, true);
  let last = null; const track = () => { const b = document.querySelector('form button[type=submit]'); if (b !== last) { last = b; const r = b?.getBoundingClientRect(); seen.buttons.push([Math.round(performance.now()), b ? 'new Save at ' + Math.round(r.y) : 'no Save']); } };
  new MutationObserver(track).observe(document, { subtree: true, childList: true });
  const place = () => { const b = document.querySelector('form button[type=submit]'); if (b) { const y = Math.round(b.getBoundingClientRect().y); if (seen.y !== y) { seen.y = y; (seen.moves ??= []).push([Math.round(performance.now()), y]); } } requestAnimationFrame(place); }; requestAnimationFrame(place);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) seen.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  addEventListener('submit', () => seen.submits++, true);
  document.addEventListener('aleef:boot-done', () => { seen.filmGone ??= Math.round(performance.now()); });
  const real = window.fetch; window.fetch = (input, init) => { const method = init?.method ?? input?.method ?? 'GET'; if (method !== 'GET' && method !== 'HEAD') seen.sent.push(method + ' ' + new URL(input?.url ?? input, location.href).pathname); return real(input, init); };
})()`;
const rows = [];
const upstream = await startUpstream({ cmd: suite.fake.cmd, port: 30561, health: suite.fake.health });
const proxy = await startFaultProxy({ port: 9100, upstream: upstream.origin });
const site = await startStatic({ dir: "www", port: 9101 });
try {
  for (let round = 1; round <= 12; round++) {
    const browser = await launch({ port: 9567, profileDir: path.join(out, "profile-" + round), width: 1440, height: 900 });
    try {
      const page = await browser.open();
      await page.viewport(1024, 900);
      const session = await sessionFor(proxy.origin, "dina");
      await setProfileLanguage(upstream.origin, session, "en");
      await page.init(seedScript(proxy.origin, session));
      await page.init("try { localStorage.setItem('" + suite.langKey + "', 'en'); } catch (e) {}");
      await page.init(probe);
      if (round % 2 === 0) await page.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.goto(site.origin + "/owner/profile/edit");
      await page.settle(20000, 800, null);
      const asked = Math.round(await page.eval("performance.now()"));
      await page.click("form button[type=submit]");
      const came = await page.waitFor("!!document.querySelector('[data-sonner-toast]')", 10000).then(() => true, () => false);
      const seen = await page.eval("({ ...window.__save, held: undefined, long: window.__save.long.slice(-8), at: location.pathname, fields: [...document.querySelectorAll('form input')].map((i) => (i.value ? 'filled' : 'empty') + (i.checkValidity() ? '' : ' invalid')) })");
      if (!came) await page.screenshot(path.join(out, "no-message-" + round + ".png"));
      let second = null;
      if (!came) { await page.click("form button[type=submit]"); second = await page.waitFor("!!document.querySelector('[data-sonner-toast]')", 10000).then(() => true, () => false); }
      rows.push({ asked, round, slow: round % 2 === 0, came, second, ...seen });
      console.log((came ? "ok   " : "RED  ") + JSON.stringify(rows.at(-1)));
      await page.close();
    } finally { await browser.close(); fs.rmSync(path.join(out, "profile-" + round), { recursive: true, force: true }); }
  }
} finally { for (const part of [site, proxy, upstream]) await part.close(); }
fs.writeFileSync(path.join(out, "save.json"), JSON.stringify(rows, null, 1));
console.log("save: " + rows.length + " starts, " + rows.filter((r) => !r.came).length + " without a message");
process.exit(rows.length === 12 && rows.every((r) => r.came) ? 0 : 1);
