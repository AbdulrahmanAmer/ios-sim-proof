import fs from "node:fs";
import path from "node:path";
import http from "node:http";
const S = new URL("../../style/swarm/tools/suite/", import.meta.url).href;
const { launch } = await import(S + "drivers/cdp.mjs");
const { startUpstream, startFaultProxy } = await import(S + "fake.mjs");
const { sessionFor, setProfileLanguage, seedScript, signedOutScript } = await import(S + "login.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dist = path.resolve(arg("--dist")), root = arg("--root"), out = arg("--out"), only = arg("--only"), port = Number(arg("--port", "9567"));
const cfg = JSON.parse(fs.readFileSync(new URL("../../style/swarm/tools/apps/aleef-user-app.suite.json", import.meta.url), "utf8"));
const real = "http://127.0.0.1:9100";
fs.mkdirSync(out, { recursive: true });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".wasm": "application/wasm" };
const site = await new Promise((ok, no) => {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = path.join(dist, p);
    if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { if (path.extname(p)) { res.writeHead(404); return res.end(); } file = path.join(dist, "index.html"); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": p.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" });
    fs.createReadStream(file).pipe(res);
  });
  server.once("error", no);
  server.listen(20000 + port, "127.0.0.1", () => ok({ origin: "http://127.0.0.1:" + (20000 + port), close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) }));
});
const probe = `(() => {
  let spin = 0; const spun = performance.now(); for (let i = 0; i < 3e6; i++) spin += Math.sqrt(i); const loop = +(performance.now() - spun).toFixed(1);
  const b = window.__boot = { loop, spin: spin > 0, shift: 0, shifts: [], release: null, landing: null, done: null, ready: null, csp: [] };
  document.addEventListener('securitypolicyviolation', (e) => b.csp.push(e.violatedDirective + ' ' + e.blockedURI));
  document.addEventListener('aleef:boot-release', () => { b.release ??= Math.round(performance.now()); });
  document.addEventListener('aleef:boot-landing', () => { b.landing ??= Math.round(performance.now()); });
  document.addEventListener('aleef:boot-done', () => { b.done ??= Math.round(performance.now()); });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { b.shift += e.value; b.shifts.push([Math.round(e.startTime), +e.value.toFixed(4), e.sources.map((s) => s.node?.className?.toString().slice(0, 40) || s.node?.nodeName).slice(0, 3)]); } }).observe({ type: 'layout-shift', buffered: true });
  const look = () => { if (b.ready === null && document.getElementById('root')?.innerText?.trim().length > 40) { b.ready = Math.round(performance.now()); mo.disconnect(); } };
  const mo = new MutationObserver(look); mo.observe(document, { subtree: true, childList: true });
})()`;
const RATE = Number(process.env.RATE ?? 4);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const started = [site], rows = [];
try {
  const up = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health }); started.push(up);
  const proxy = await startFaultProxy({ port: 9100, upstream: up.origin }); started.push(proxy);
  for (const [where, persona, route] of [["home", "dina", "/owner"], ["signin", null, "/auth/login"]]) for (const lang of ["en", "ar"]) for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
    const key = [where, lang, width, theme].join("-");
    if (only && !key.includes(only)) continue;
    const start = () => launch({ port: [9561, 9562, 9563, 9564, 9565, 9567, 9568, 9569][Math.floor(Math.random() * 8)], profileDir: path.join(out, "profile"), width, height: 844 }); const browser = await start().catch(() => start()).catch(() => start()).catch(() => start());
    try {
      const page = await browser.open();
      await page.viewport(width, width === 390 ? 844 : 900);
      const s = persona && await sessionFor(proxy.origin, persona);
      if (s) await setProfileLanguage(up.origin, s, lang);
      await page.init(s ? seedScript(real, s) : signedOutScript(real));
      await page.init("localStorage.setItem('app_language','" + lang + "');localStorage.setItem('theme','" + theme + "')");
      await page.init(probe);
      if (process.env.PLANT_SHIFT) await page.init("addEventListener('aleef:boot-release', () => {}); setTimeout(() => { const d = document.createElement('div'); d.style.height = '120px'; document.body.prepend(d); }, 6000)");
      for (const start of ["cold", "second"]) {
        await page.send("Emulation.setCPUThrottlingRate", { rate: RATE });
        const t0 = Date.now(); let n = 0; const taken = [];
        const sheet = async () => { const at = Date.now() - t0; await page.screenshot(path.join(out, key + "-" + start + "-" + String(n++).padStart(2, "0") + ".png")).catch(() => {}); taken.push(at); };
        if (start === "cold") await page.goto(site.origin + route); else await page.eval("location.reload()");
        while (Date.now() - t0 < 9000 * Math.max(1, RATE / 4)) { await sheet(); if (await page.eval("window.__boot?.done !== null && performance.now() - window.__boot.done > 900").catch(() => false)) break; }
        await page.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        await page.settle(15000, 900, cfg.ready); await wait(600); await sheet();
        const b = await page.eval("({ ...window.__boot, left: !!document.getElementById('boot'), on: document.documentElement.classList.contains('boot-on'), dark: document.documentElement.classList.contains('dark'), dir: document.documentElement.dir, wide: document.documentElement.scrollWidth - innerWidth, hidden: [...document.querySelectorAll('main *')].filter((e) => e.checkVisibility() && +getComputedStyle(e).opacity < 0.05 && e.getBoundingClientRect().height > 20 && (e.innerText || '').trim()).map((e) => e.innerText.slice(0, 30)).slice(0, 4) })");
        const bar = b.shifts.filter(([, v, from]) => width === 1440 && v < 0.0107 && from.every((n) => /^(light|dark|bg|html|body)$/i.test(n))).reduce((n, [, v]) => n + v, 0), own = b.shift - bar;
        const red = [b.left && "the film is still there", b.on && "the page is still hidden", b.csp.length && "csp " + b.csp[0], b.release === null && "no release", b.release > 9900 && "held until the film's own limit", own > 0.02 && "shift " + b.shift.toFixed(3), b.dark !== (theme === "dark") && "theme", (b.dir === "rtl") !== (lang === "ar") && "direction", b.wide > 0 && "sideways " + b.wide, b.hidden.length && "invisible text " + b.hidden, page.logs.exceptions.length && page.logs.exceptions[0]].filter(Boolean);
        rows.push({ key, start, red, loop: b.loop, ready: b.ready, release: b.release, landing: b.landing, done: b.done, shift: +b.shift.toFixed(4), bar, shifts: b.shifts.slice(0, 12), frames: taken });
        console.log((red.length ? "RED  " : "ok   ") + key + " " + start + "  loop " + b.loop + " ms, content " + b.ready + " ms, seen and tappable " + b.release + " ms, last surface " + b.landing + " ms, film gone " + b.done + " ms, shift " + own.toFixed(4) + " (scrollbar " + bar.toFixed(4) + ")" + ", " + n + " pictures" + (red.length ? "  " + red.join(" ;; ") : ""));
      }
      await page.close();
    } catch (e) { rows.push({ key, red: [e.message] }); console.log("RED  " + key + "  RUN " + e.message.slice(0, 200)); }
    finally { await browser.close(); }
    fs.writeFileSync(path.join(out, "rows.json"), JSON.stringify(rows, null, 1));
  }
} finally { for (const s of started.reverse()) await s.close().catch(() => {}); }
fs.rmSync(path.join(out, "profile"), { recursive: true, force: true });
const bad = rows.filter((r) => r.red.length).length;
console.log("boot-shots: " + rows.length + " starts, " + bad + " red");
process.exit(bad ? 1 : 0);
