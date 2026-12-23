import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.join(HERE, "..", "..", "style/swarm/tools");
const imp = (f) => import(pathToFileURL(path.join(TOOLS, "suite", f)).href);
const { launch } = await imp("drivers/cdp.mjs");
const { startUpstream, startFaultProxy, startStatic } = await imp("fake.mjs");
const { sessionFor, setProfileLanguage, seedScript, signedOutScript } = await imp("login.mjs");
const { makeGate } = await import("../../android/outputs/android-gate.mjs");
const { journeys } = await import("./journeys.mjs");

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = null;
const cfg = JSON.parse(fs.readFileSync(path.join(TOOLS, "apps/aleef-user-app.suite.json"), "utf8"));
if (opt("--answers")) cfg.fake.cmd[cfg.fake.cmd.indexOf("--defaults") + 1] = path.resolve(opt("--answers"));
const supabaseUrl = "http://127.0.0.1:9100";
const port = Number(opt("--port", "9565"));
const wanted = opt("--cases", "J1,J2,J3,J4,J5,J6,J7,J8,N10").split(",");
const lang = opt("--lang", "en");
const red = argv.includes("--red");
const live = null;
const noWrites = argv.includes("--no-writes");
const out = path.resolve(opt("--out", "proof/signup"));
fs.mkdirSync(path.join(out, "shots"), { recursive: true });

let front = null, proxy = null, page = null, fulfiller = null, browser = null, origin = null;
const G = live ? live.gate : await makeGate(supabaseUrl, () => front.origin);
const rows = [];
const record = (id, assertion, ok, detail, extra = {}) => { rows.push({ assertion: id + ":" + assertion, ok, detail: String(detail ?? "").slice(0, 500), shot: extra.shot ?? null }); console.log((ok ? "PASS " : "FAIL ") + id + " " + assertion + "  " + String(detail ?? "").slice(0, 300)); fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ leg: "browser-dry", rows }, null, 2)); };
async function waitFor(what, fn, ms) { const until = Date.now() + ms; for (;;) { let v = null; try { v = await fn(); } catch {} if (v) return v; if (Date.now() > until) throw new Error(what + " did not happen in " + Math.round(ms / 1000) + " s"); await sleep(300); } }
const state = () => page.eval("JSON.stringify({ path: location.pathname, session: Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).length, text: document.body.innerText.replace(/\\s+/g, ' '), dark: document.documentElement.classList.contains('dark'), dir: document.documentElement.dir })").then(JSON.parse);
const look = (finder) => page.eval("(() => { const e = " + finder + "; if (!e) return null; const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return JSON.stringify({ x, y, top: r.top, bottom: r.bottom, h: innerHeight, free: !!hit && (e === hit || e.contains(hit) || hit.contains(e) || !!hit.closest('label')?.contains(e)), value: e.value }); })()").then((t) => t && JSON.parse(t));
async function touch(finder, what) {
  const found = await waitFor(what, async () => look(finder), 12000).catch(() => null);
  if (!found) throw new Error(what + ": not on the screen; screen says: " + (await state()).text.slice(0, 300));
  let e = found;
  for (let i = 0; i < 4 && !(e.free && e.top >= 0 && e.bottom <= e.h); i++) { await page.eval("(" + finder + ")?.scrollIntoView({ block: 'center' })"); await sleep(500); e = await look(finder); }
  if (!e?.free) throw new Error(what + ": covered or out of reach after scrolling");
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: e.x, y: e.y }] });
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(700);
}
async function type(finder, text, what) {
  await touch(finder, what);
  await page.eval("(() => { const e = " + finder + "; e.focus(); e.select?.(); })()");
  await page.send("Input.insertText", { text });
  await sleep(400);
  const got = (await look(finder))?.value;
  return { kb: true, visible: true, ok: got === text, got };
}
async function open({ persona = null, lang = "en", route = "/", clear = true }) {
  if (page) await page.close().catch(() => {});
  fulfiller?.close();
  page = await browser.open();
  await page.viewport(408, 906, true);
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const target = (await (await fetch(browser.endpoint + "/json", { signal: AbortSignal.timeout(5000) })).json()).filter((t) => t.type === "page" && t.url === "about:blank").at(0);
  if (live) { await live.servePages(page); await page.send("Network.setBypassServiceWorker", { bypass: true }); }
  else fulfiller = await G.startFulfiller(target.webSocketDebuggerUrl);
  await page.send(red ? "Browser.resetPermissions" : "Browser.grantPermissions", red ? {} : { origin, permissions: ["geolocation"] });
  await page.send("Emulation.setGeolocationOverride", { latitude: 30.0444, longitude: 31.2357, accuracy: 10 });
  const session = !persona ? null : live ? live.session : await sessionFor(proxy.origin, persona);
  if (session) await setProfileLanguage(proxy.origin, session, lang);
  await page.init(G.BLOBS);
  if (clear) {
    await page.goto(origin + "/robots.txt"); await sleep(500);
    await page.eval("localStorage.clear(); sessionStorage.clear(); indexedDB.databases ? indexedDB.databases().then((d) => Promise.all(d.map((x) => indexedDB.deleteDatabase(x.name)))) : 1");
  }
  await page.init(session ? seedScript(supabaseUrl, session) : signedOutScript(supabaseUrl));
  await page.init("try { localStorage.setItem(" + JSON.stringify(cfg.langKey) + ", " + JSON.stringify(lang) + "); } catch (e) {}");
  await page.goto(origin + route);
  await page.settle(20000);
  await page.clearInit();
  await page.eval(G.BLOBS);
  return session;
}
const tellWhy = async () => {
  const bare = (u) => String(u).split("?")[0].slice(0, 110);
  const logs = page.logs ?? {};
  for (const x of [...(logs.exceptions ?? []), ...(logs.console ?? [])].slice(0, 12)) console.log("  page said: " + JSON.stringify(x).replace(/eyJ[\w.-]+/g, "[token]").slice(0, 260));
  const all = logs.requests ?? [];
  console.log("  requests " + all.length + ", not good: " + all.filter((r) => !(r.status >= 200 && r.status < 400)).slice(0, 12).map((r) => (r.status ?? r.failed ?? "open") + " " + bare(r.url)).join(" | "));
  console.log("  page: " + await page.eval("JSON.stringify({ at: location.href.split('?')[0], state: document.readyState, age: Math.round(performance.now()), html: document.documentElement.className, boot: window.aleefBoot?.state, root: document.getElementById('root')?.childElementCount, scripts: performance.getEntriesByType('resource').filter((e) => /assets.*js/.test(e.name)).length, sw: !!navigator.serviceWorker?.controller })").catch((e) => e.message));
};
const h = {
  mode: "browser", lang, red, record, waitFor, sleep, state, look, touch, type, gate: G.gate, demo: G.demo, sbOrigin: G.sbOrigin,
  page: () => page, start: open,
  proxyOrigin: () => proxy.origin, origin: () => origin,
  sessionFor: (persona) => sessionFor(proxy.origin, persona),
  setLanguage: (session, l) => setProfileLanguage(proxy.origin, session, l),
  failed: (id) => rows.some((r) => r.assertion.startsWith(id + ":") && !r.ok),
  shot: async (name) => { const f = path.join(out, "shots", name + ".png"); await page.screenshot(f).catch(() => {}); return f; },
  hideKeyboard: async () => {},
  back: async () => { await page.eval("history.back()"); await sleep(1200); },
  videoStart: () => {}, videoStop: () => {},
  pickPhoto: async (openFinder, file) => {
    await page.send("Page.setInterceptFileChooserDialog", { enabled: true });
    let node = null;
    page.on((d) => { if (d.method === "Page.fileChooserOpened") node = d.params.backendNodeId; });
    await touch(openFinder, "the photo button");
    await waitFor("the file chooser", async () => node, 8000);
    await page.send("DOM.setFileInputFiles", { files: [file], backendNodeId: node });
    await page.send("Page.setInterceptFileChooserDialog", { enabled: false });
    await sleep(2500);
  },
  pickDate: async (finder, iso) => {
    await page.eval("(() => { const e = " + finder + "; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, " + JSON.stringify(iso) + "); e.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await sleep(400);
  },
  returnFromPayment: async (outcome, ref) => {
    const last = G.gate.log.filter((l) => /paymob|intention/i.test(l)).at(-1);
    await page.goto(origin + "/payments/paymob/return?orderRef=" + (outcome === "paid" ? "PAID-" : "FAIL-") + encodeURIComponent(ref)); await sleep(1500); await page.settle(15000); await page.eval(G.BLOBS);
    return last;
  },
  reopen: async () => { await page.eval("location.reload()"); await sleep(1500); await page.settle(20000); await page.eval(G.BLOBS); },
};
async function startRpcFront(listenPort, upstream) {
  const call = (path, init) => fetch(upstream + path, { ...init, signal: AbortSignal.timeout(15000) });
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    try {
      let r;
      const lost = noWrites && ["POST", "PATCH", "DELETE"].includes(req.method) && req.url.startsWith("/rest/v1/") && (!req.url.startsWith("/rest/v1/rpc/") || /\/(cancel_appointment|book_appointment|upsert_profile)$/.test(req.url));
      if (lost) {
        let sent = {}; try { sent = JSON.parse(body); } catch {}
        const row = { id: "00000000-0000-4000-8000-000000000000", created_at: new Date().toISOString(), ...[sent].flat()[0] };
        r = new Response(JSON.stringify(/pgrst.object/.test(req.headers.accept ?? "") ? row : [row]), { status: 200, headers: { "content-type": "application/json" } });
      } else if (req.method === "POST" && req.url === "/rest/v1/rpc/cancel_appointment") r = await call("/rest/v1/appointments?id=eq." + JSON.parse(body).p_appointment_id, { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ status: "cancelled" }) });
      else r = await call(req.url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !/^(host|connection|content-length|accept-encoding)$/.test(k))), body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
      const headers = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding|connection)$/.test(k)));
      res.writeHead(r.status, headers); res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.writeHead(502); res.end(String(e.message)); }
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(listenPort, "127.0.0.1", ok); });
  return { origin: "http://127.0.0.1:" + listenPort, close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }) };
}
let fake = null, site = null, failed = false;
try {
  if (live) { origin = live.origin; front = proxy = await live.startFront(22000 + port); }
  else {
  site = await startStatic({ dir: opt("--dist", "www"), port: 23000 + port });
  origin = site.origin;
  fake = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health });
  proxy = await startFaultProxy({ port: 22000 + port, upstream: fake.origin });
  front = await startRpcFront(22000 + port + 500, proxy.origin);
  }
  browser = await launch({ port, profileDir: opt("--profile", path.join(out, "profile")), width: 408, height: 906, outside: !!live });
  const J = journeys(h);
  for (const c of wanted) {
    if (!J[c]) { record(c, "RUN", false, "no such journey"); continue; }
    try { await J[c](); } catch (e) { record(c, "JOURNEY", false, "stopped: " + e.message, { shot: await h.shot(c + "-stopped") }); if (live) await tellWhy(); }
    await fetch(proxy.origin + "/__dev/fault", { method: "DELETE", signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
} finally {
  if (live) console.log("CLEANED " + JSON.stringify(await live.clean()));
  try { await page?.close(); } catch {}
  fulfiller?.close();
  await browser?.close();
  for (const s of [front, proxy, fake, site]) { try { await s?.close(); } catch {} }
}
failed = rows.some((r) => !r.ok);
console.log((noWrites ? "NO-WRITES RUN (saves are dropped, FAIL expected) " : "") + (red ? "RED RUN (data taken away, FAIL expected) " : "") + "journeys-browser: " + rows.filter((r) => r.ok).length + " passed, " + rows.filter((r) => !r.ok).length + " failed; " + out);
process.exit(failed ? 1 : 0);
