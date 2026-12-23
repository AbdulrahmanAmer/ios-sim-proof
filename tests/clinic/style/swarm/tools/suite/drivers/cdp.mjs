import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"];

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl); let id = 0; const pend = new Map(); const handlers = [];
    const timer = setTimeout(() => reject(new Error("cdp: no connection to " + wsUrl + " in 10 s")), 10000);
    ws.onerror = () => reject(new Error("cdp: socket error on " + wsUrl));
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); clearTimeout(p.t); d.error ? p.reject(new Error("cdp " + p.method + ": " + d.error.message)) : p.resolve(d.result); } else for (const h of handlers) h(d); };
    ws.onopen = () => { clearTimeout(timer); resolve({
      send: (method, params = {}, ms = 30000) => new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { pend.delete(i); rej(new Error("cdp " + method + ": no answer in " + ms + " ms")); }, ms); pend.set(i, { resolve: res, reject: rej, method, t }); ws.send(JSON.stringify({ id: i, method, params })); }),
      on: (h) => handlers.push(h), close: () => { try { ws.close(); } catch {} },
    }); };
  });
}

async function makePage(wsUrl, closeTarget) {
  const c = await connect(wsUrl);
  const logs = { console: [], exceptions: [], requests: [] };
  const inflight = new Map(); let lastActivity = Date.now(); const routes = []; const inits = [];
  c.on((d) => {
    if (d.method === "Runtime.exceptionThrown") logs.exceptions.push(String(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text || "").slice(0, 300));
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") logs.console.push(d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    else if (d.method === "Network.requestWillBeSent") { inflight.set(d.params.requestId, { url: d.params.request.url, method: d.params.request.method }); lastActivity = Date.now(); }
    else if (d.method === "Network.responseReceived") { const r = inflight.get(d.params.requestId); if (r) r.status = d.params.response.status; }
    else if (d.method === "Network.loadingFinished" || d.method === "Network.loadingFailed") { const r = inflight.get(d.params.requestId); if (r) { inflight.delete(d.params.requestId); logs.requests.push({ ...r, failed: d.method === "Network.loadingFailed" ? (d.params.errorText || "failed") : null }); } lastActivity = Date.now(); }
    else if (d.method === "Page.frameNavigated" && !d.params.frame.parentId) { inflight.clear(); lastActivity = Date.now(); }
    else if (d.method === "Network.webSocketCreated") logs.requests.push({ url: d.params.url, method: "WS", status: null, failed: null });
    else if (d.method === "Fetch.requestPaused") {
      const u = d.params.request.url; const r = routes.find((x) => u.startsWith(x.from));
      if (r?.answer) r.answer(u).then((f) => c.send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: f.status, responseHeaders: f.headers, body: f.body }), () => c.send("Fetch.failRequest", { requestId: d.params.requestId, errorReason: "ConnectionFailed" })).catch(() => {});
      else c.send("Fetch.continueRequest", r ? { requestId: d.params.requestId, url: r.to + u.slice(r.from.length) } : { requestId: d.params.requestId }).catch(() => {});
    }
  });
  await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Network.enable");
  const ev = async (expression, ms = 30000) => { const r = await c.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error("page eval: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const page = {
    logs,
    init: async (source) => { const r = await c.send("Page.addScriptToEvaluateOnNewDocument", { source }); inits.push(r.identifier); },
    clearInit: async () => { for (const identifier of inits.splice(0)) await c.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => {}); },
    reroute: async (fromOrigin, toOrigin) => { routes.push({ from: fromOrigin, to: toOrigin }); await c.send("Fetch.enable", { patterns: routes.map((r) => ({ urlPattern: r.from + "/*" })) }); },
    answer: async (fromOrigin, answer) => { routes.push({ from: fromOrigin, answer }); await c.send("Fetch.enable", { patterns: routes.map((r) => ({ urlPattern: r.from + "/*" })) }); },
    viewport: (width, height, mobile = width < 600) => c.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }),
    goto: async (url) => { logs.console.length = 0; logs.exceptions.length = 0; logs.requests.length = 0; inflight.clear(); const r = await c.send("Page.navigate", { url }); if (r.errorText) throw new Error("goto " + url + ": " + r.errorText); },
    eval: ev,
    send: (method, params, ms) => c.send(method, params, ms),
    on: (handler) => c.on(handler),
    waitFor: async (expression, ms = 15000) => { const until = Date.now() + ms; for (;;) { let v = false; try { v = await ev(expression, 5000); } catch {} if (v) return v; if (Date.now() > until) throw new Error("waitFor: not true in " + ms + " ms: " + expression.slice(0, 120)); await sleep(150); } },
    settle: async (ms = 15000, quietMs = 700, readyExpr = null) => {
      const until = Date.now() + ms;
      const probe = "(() => { if (!window.__suiteMo) { window.__suiteLast = performance.now(); window.__suiteMo = new MutationObserver(() => { window.__suiteLast = performance.now(); }); window.__suiteMo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); } return { state: document.readyState, still: performance.now() - window.__suiteLast, ready: " + (readyExpr ? "!!(" + readyExpr + ")" : "true") + " }; })()";
      for (;;) {
        let p = null; try { p = await ev(probe, 5000); } catch {}
        if (p && p.state === "complete" && p.ready && p.still >= quietMs && inflight.size === 0 && Date.now() - lastActivity >= quietMs) return true;
        if (Date.now() > until) return false;
        await sleep(120);
      }
    },
    click: async (css) => { const pt = await ev("(() => { const e = document.querySelector(" + JSON.stringify(css) + "); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()"); if (!pt) throw new Error("click: nothing matches " + css); for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await c.send("Input.dispatchMouseEvent", { type, x: pt[0], y: pt[1], button: "left", clickCount: 1 }); },
    type: async (css, text) => { const ok = await ev("(() => { const e = document.querySelector(" + JSON.stringify(css) + "); if (!e) return false; e.focus(); if (e.select) e.select(); return true; })()"); if (!ok) throw new Error("type: nothing matches " + css); await c.send("Input.insertText", { text }); },
    screenshot: async (file) => { const s = await c.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(s.data, "base64")); },
    close: async () => { c.close(); if (closeTarget) await closeTarget(); },
  };
  return page;
}

function listeners(port) {
  if (process.platform !== "win32") {
    const r = spawnSync("ss", ["-ltnpH", "sport = :" + port], { encoding: "utf8", timeout: 15000 });
    return [...new Set([...(r.stdout ?? "").matchAll(/pid=(\d+)/g)].map((m) => Number(m[1])))];
  }
  const r = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8", timeout: 15000, windowsHide: true });
  const r6 = spawnSync("netstat", ["-ano", "-p", "TCPv6"], { encoding: "utf8", timeout: 15000, windowsHide: true });
  return ((r.stdout ?? "") + (r6.stdout ?? "")).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((f) => f[3] === "LISTENING" && f[1].endsWith(":" + port)).map((f) => Number(f[4]));
}

export async function launch({ port, profileDir, width = 390, height = 844, exe, outside = false } = {}) {
  if (!(port >= 9561 && port <= 9569)) throw new Error("cdp: the suite's browsers use ports 9561-9569 only (9555 is the owner's); got " + port);
  const bin = exe ?? EDGE.find((p) => fs.existsSync(p)); if (!bin) throw new Error("cdp: Edge not found");
  const taken = listeners(port); if (taken.length) throw new Error("cdp: EADDRINUSE port " + port + " belongs to process " + taken.join(", "));
  fs.mkdirSync(profileDir, { recursive: true });
  const child = spawn(bin, ["--headless=new", "--mute-audio", "--remote-debugging-port=" + port, "--user-data-dir=" + profileDir, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync", "--window-size=" + width + "," + height,
    ...(outside ? [] : ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost"]), "about:blank"], { stdio: "ignore", windowsHide: true });
  const http = "http://127.0.0.1:" + port;
  const until = Date.now() + 20000;
  for (;;) { try { const r = await fetch(http + "/json/version", { signal: AbortSignal.timeout(1500) }); if (r.ok) break; } catch {} if (Date.now() > until) { try { child.kill(); } catch {} throw new Error("cdp: Edge did not open port " + port + " in 20 s"); } await sleep(200); }
  const owners = listeners(port); if (owners.length !== 1 || owners[0] !== child.pid) { try { child.kill(); } catch {} throw new Error("cdp: EADDRINUSE port " + port + " is not only ours: " + owners.join(", ") + ", ours is " + child.pid); }
  return {
    pid: child.pid, endpoint: http,
    open: async () => { const t = await (await fetch(http + "/json/new?about:blank", { method: "PUT", signal: AbortSignal.timeout(10000) })).json(); return makePage(t.webSocketDebuggerUrl, async () => { await fetch(http + "/json/close/" + t.id, { signal: AbortSignal.timeout(5000) }).catch(() => {}); }); },
    close: async () => {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", timeout: 15000 });
      await sleep(400);
      try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
    },
  };
}
export const attach = (wsUrl) => makePage(wsUrl, null);
