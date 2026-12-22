import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon", ".txt": "text/plain", ".wasm": "application/wasm", ".map": "application/json" };
const listen = (server, port) => new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve({ port, origin: "http://127.0.0.1:" + port, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) })); });

const WINDOWS = process.platform === "win32";
export function stopTree(pid, { windows = WINDOWS, kill = process.kill, run = spawnSync } = {}) {
  if (windows) { run("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", timeout: 15000 }); return; }
  try { kill(-pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
}

export function startStatic({ dir, port }) {
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, "index.html"))) throw new Error("static: no index.html in " + root);
  return listen(http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = path.join(root, p);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { if (path.extname(p)) { res.writeHead(404); return res.end("not found"); } file = path.join(root, "index.html"); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  }), port);
}

export async function startUpstream({ cmd, port, health = "/__health" }) {
  const args = cmd.map((a) => a.replace("{port}", String(port)));
  const child = spawn(args[0] === "node" ? process.execPath : args[0], args.slice(1), { stdio: "ignore", windowsHide: true, detached: !WINDOWS });
  const origin = "http://127.0.0.1:" + port; const until = Date.now() + 15000;
  for (;;) { try { const r = await fetch(origin + health, { signal: AbortSignal.timeout(1000) }); if (r.ok) break; } catch {} if (child.exitCode !== null) throw new Error("fake: the upstream ended at once (exit " + child.exitCode + "): " + args.join(" ")); if (Date.now() > until) { child.kill(); throw new Error("fake: the upstream did not answer " + health + " in 15 s"); } await sleep(150); }
  return { pid: child.pid, port, origin, close: async () => stopTree(child.pid) };
}

export function startFaultProxy({ port, upstream }) {
  let faults = []; const fired = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS" };
  const readBody = (req) => new Promise((r) => { const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => r(Buffer.concat(chunks))); });
  return listen(http.createServer(async (req, res) => {
    const body = await readBody(req);
    if (req.url.startsWith("/__dev/fault")) {
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
      if (req.method === "POST") { let f; try { f = JSON.parse(body.toString() || "{}"); } catch { f = {}; } if (!f.match) { res.writeHead(400, cors); return res.end('{"message":"match is required"}'); } faults.push({ times: 1, ...f }); }
      else if (req.method === "DELETE") faults = [];
      res.writeHead(200, { ...cors, "content-type": "application/json" }); return res.end(JSON.stringify({ armed: faults, fired }));
    }
    const f = req.method === "OPTIONS" ? null : faults.find((x) => req.url.includes(x.match) && x.times > 0);
    if (f) {
      f.times--; fired.push({ at: new Date().toISOString(), url: req.url.slice(0, 200), fault: f.match });
      if (f.delayMs) await sleep(f.delayMs);
      if (f.timeout) return;
      if (f.status) { res.writeHead(f.status, { ...cors, "content-type": "application/json" }); return res.end(JSON.stringify({ message: "injected fault " + f.status, code: "injected" })); }
    }
    const u = new URL(upstream + req.url);
    const up = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: req.method, headers: { ...req.headers, host: u.host }, timeout: 30000 }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("timeout", () => up.destroy(new Error("upstream timeout")));
    up.on("error", (e) => { if (!res.headersSent) res.writeHead(502, cors); res.end(JSON.stringify({ message: "fake upstream: " + e.message })); });
    up.end(body);
  }), port);
}
