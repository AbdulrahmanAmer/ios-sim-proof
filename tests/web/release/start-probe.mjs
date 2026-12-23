import fs from "node:fs";
const S = new URL("../../style/swarm/tools/suite/", import.meta.url).href;
const { launch } = await import(S + "drivers/cdp.mjs");
const { startStatic, startUpstream, startFaultProxy } = await import(S + "fake.mjs");
const { sessionFor, setProfileLanguage, seedScript } = await import(S + "login.mjs");
const cfg = JSON.parse(fs.readFileSync(new URL("../../style/swarm/tools/apps/aleef-user-app.suite.json", import.meta.url), "utf8"));
const args = Object.fromEntries(process.argv.slice(2).map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
const port = Number(args.port ?? 9565), RUNS = JSON.parse(args.runs);
const real = "http://127.0.0.1:9100";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OBS = `(() => { let api; Object.defineProperty(window, 'aleefBoot', { configurable: true, get: () => api, set: (v) => { api = v; const real = v.end; v.end = (plan) => { window.__endAt = Math.round(performance.now()); if (window.__prof) { const t = performance.now(); (function markEnd() { while (performance.now() - t < 4); })(); } const r = real(plan); window.__endCost = +(performance.now() - window.__endAt).toFixed(1); return r; }; } }); const painted = new MessageChannel(); painted.port1.onmessage = () => { if (window.__ready !== null && window.__usable === undefined && !document.documentElement.classList.contains('boot-on')) { const a = document.querySelector('main a[href="/owner/network"]'); const q = a && a.getBoundingClientRect(); const hit = q && document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (hit && a.contains(hit) && getComputedStyle(document.getElementById('root')).opacity === '1') window.__usable = Math.round(performance.now()); } }; window.__ls = []; window.__ready = null; window.__frames = []; let last = 0; const tick = (t) => { if (last) window.__frames.push(t - last); last = t; if (window.__ready === null) { const r = document.querySelector('.lz-hero-b__ring'); if (r && r.getBoundingClientRect().height > 0) window.__ready = Math.round(performance.now()); } if (window.__usable === undefined) painted.port2.postMessage(0); if (t < 15000) requestAnimationFrame(tick); }; requestAnimationFrame(tick); document.addEventListener('aleef:boot-done', () => { window.__done = Math.round(performance.now()); }); document.addEventListener('aleef:boot-landing', () => { window.__ls.push({ v: 0, t: Math.round(performance.now()), src: ['BOOT-LANDING'] }); }); new PerformanceObserver((list) => { for (const e of list.getEntries()) { if (e.hadRecentInput) continue; window.__ls.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime), src: (e.sources || []).map((s) => { const n = s.node; const d = n && n.nodeType === 1 ? n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + (n.className && typeof n.className === "string" ? "." + n.className.trim().split(/\\s+/).slice(0, 3).join(".") : "") : n ? "#text:" + (n.textContent || "").slice(0, 30) : "?"; const par = n && n.parentElement ? n.parentElement.tagName.toLowerCase() + "." + String(n.parentElement.className || "").trim().split(/\\s+/).slice(0, 2).join(".") + " < " + (n.parentElement.parentElement ? String(n.parentElement.parentElement.className || n.parentElement.parentElement.tagName).slice(0, 40) : "") : ""; return d + " in " + par + " " + JSON.stringify([s.previousRect.y, s.previousRect.height, s.currentRect.y, s.currentRect.height].map(Math.round)); }) }); } }).observe({ type: "layout-shift", buffered: true }); })()`;
const QUIET = `(() => { window.__ls = []; window.__ready = null; window.__frames = [0]; let api; Object.defineProperty(window, 'aleefBoot', { configurable: true, get: () => api, set: (v) => { api = v; const real = v.end; v.end = (plan) => { window.__endAt = Math.round(performance.now()); return real(plan); }; } });
const painted = new MessageChannel(); painted.port1.onmessage = () => { const a = document.querySelector('main a[href="/owner/network"]'); const q = a && a.getBoundingClientRect(); const hit = q && document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (hit && a.contains(hit) && !document.documentElement.classList.contains('boot-on')) window.__usable = Math.round(performance.now()); };
const shown = () => requestAnimationFrame(() => painted.port2.postMessage(0));
const watch = new MutationObserver(() => { if (!document.querySelector('.lz-hero-b__ring')) return; watch.disconnect(); window.__ready = Math.round(performance.now()); if (!api) shown(); });
watch.observe(document, { childList: true, subtree: true });
document.addEventListener('aleef:boot-release', () => { const ring = document.querySelector('.lz-hero-b__ring'); if (ring) painted.port2.postMessage(0); }); })()`;
const started = [], results = [];
try {
  const up = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health }); started.push(up);
  const proxy = await startFaultProxy({ port: 9100, upstream: up.origin }); started.push(proxy);
  const sites = {}; for (const [i, [name, dir]] of Object.entries(JSON.parse(args.dists)).entries()) { sites[name] = await startStatic({ dir, port: 23000 + i }); started.push(sites[name]); }

  const b = await launch({ port, profileDir: args.profile }); started.push(b);
  const session = await sessionFor(proxy.origin, "dina");
  for (const run of RUNS) {
    await setProfileLanguage(up.origin, session, run.lang);
    const page = await b.open();
    await page.viewport(390, 844);
    await page.init(seedScript(real, session));
    await page.init("localStorage.setItem('notification_permission_asked','true');localStorage.setItem('app_language','" + run.lang + "');localStorage.setItem('theme','" + run.theme + "')");
    await page.init(run.quiet ? QUIET : OBS);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: run.reduced ? 'reduce' : 'no-preference' }] });
    if (run.cpu) await page.send("Emulation.setCPUThrottlingRate", { rate: run.cpu });
    await fetch(proxy.origin + "/__dev/fault", { method: "DELETE", signal: AbortSignal.timeout(5000) });
    for (const [match, delayMs, status] of run.late ?? []) await fetch(proxy.origin + "/__dev/fault", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ match, delayMs, status, times: 50 }), signal: AbortSignal.timeout(5000) });
    if (run.profile) { await page.init('window.__prof = true'); await page.send('Profiler.enable', {}); await page.send('Profiler.setSamplingInterval', { interval: 500 }); await page.send('Profiler.start', {}); }
    const t0 = Date.now();
    await page.goto(sites[run.site].origin + run.path);
    const peeks = [];
    if (run.tapAfterEnd !== undefined) {
      for (let i = 0; i < 400 && !(await page.eval("window.__endAt || 0")); i++) await sleep(20);
      await sleep(run.tapAfterEnd);
      const before = JSON.parse(await page.eval("(() => { const q = document.querySelector('main a[href=\"/owner/network\"]').getBoundingClientRect(); return JSON.stringify({ x: q.left + q.width / 2, y: q.top + q.height / 2, film: !!document.getElementById('boot'), since: Math.round(performance.now() - window.__endAt), path: location.pathname }); })()"));
      for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: before.x, y: before.y, button: "left", clickCount: 1 });
      await sleep(100);
      peeks.push(JSON.stringify(before) + " -> " + await page.eval("JSON.stringify({ path: location.pathname, film: !!document.getElementById('boot') })"));
    }
    for (const at of run.peek ?? []) {
      await sleep(Math.max(0, at - (Date.now() - t0)));
      peeks.push(at + " " + await page.eval("JSON.stringify({ place: !!document.querySelector('main section .h-\\\\[117px\\\\]'), alert: document.querySelectorAll('main a[href*=\"/vaccinations\"]').length, notice: [...document.querySelectorAll('[role=status],[role=alert]')].map((n) => n.textContent.trim().slice(0, 60)).filter(Boolean) })"));
    }
    await sleep(Math.max(0, (run.wait ?? 6000) - (Date.now() - t0)));
    if (run.untilUsable) { for (let i = 0; i < 300 && !(await page.eval('window.__usable || 0')); i++) await sleep(100); await sleep(1500); }
    let prof = null;
    if (run.profile) {
      const { profile } = await page.send("Profiler.stop", {});
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      let t = 0, from = null; const self = {}, top = {};
      profile.samples.forEach((id, i) => {
        t += profile.timeDeltas[i] / 1000;
        const n = byId.get(id);
        if (n.callFrame.functionName === "markEnd") from = t;
        if (from === null || t > from + run.profile) return;
        const name = (f) => (f.functionName || "anon") + "@" + f.url.split("/").pop().slice(0, 24) + ":" + f.lineNumber + ":" + f.columnNumber;
        self[name(n.callFrame)] = (self[name(n.callFrame)] ?? 0) + profile.timeDeltas[i] / 1000;
        const seen = new Set(); for (let p = id; p !== undefined; p = parent.get(p)) { const k = name(byId.get(p).callFrame); if (!seen.has(k)) { seen.add(k); top[k] = (top[k] ?? 0) + profile.timeDeltas[i] / 1000; } }
      });
      const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, v]) => k + " " + v.toFixed(0));
      prof = { self: list(self), total: list(top) };
    }
    const ls = JSON.parse(await page.eval("JSON.stringify(window.__ls)"));
    const marks = JSON.parse(await page.eval("JSON.stringify({ slowReq: performance.getEntriesByType('resource').filter((e) => e.duration > 700 || (/auth|health|reach/.test(e.name) && !/assets/.test(e.name))).map((e) => e.name.replace(/^https?:..[^/]+/, '').slice(0, 60) + ' ' + Math.round(e.startTime) + '+' + Math.round(e.duration)).slice(0, 12), endAt: window.__endAt || null, usable: window.__usable ?? null, endCost: window.__endCost ?? null, ready: window.__ready, done: window.__done || null, landing: (window.__ls.find((e) => e.src[0] === 'BOOT-LANDING') || {}).t || null, long: window.__frames.filter((f) => f > 20).length, worst: Math.round(Math.max(0, ...window.__frames)), boot: !!document.getElementById('boot'), fcp: (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || null })"));
    results.push({ name: run.name, cpu: run.cpu, round: run.round, cls: +ls.reduce((s, e) => s + e.v, 0).toFixed(4), shifts: ls, marks, peeks, prof });
    await page.close();
  }
} catch (e) { results.push({ error: String(e.stack || e).slice(0, 800) }); }
finally { for (const s of started.reverse()) await Promise.resolve(s.close()).catch(() => {}); }
console.log(JSON.stringify(results));
