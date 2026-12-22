import http from "node:http";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS", "access-control-expose-headers": "Content-Range,Content-Type" };

const readBody = (req) => new Promise((resolve) => { const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => resolve(Buffer.concat(chunks))); });

export const urlHasAll = (url, match) => { const parts = [].concat(match ?? []); return parts.length > 0 && parts.every((part) => typeof part === "string" && part.length > 0 && url.includes(part)); };

export function startOverlay({ port, upstream, defaults = [], whenReady = Promise.resolve() }) {
  let overrides = [];
  let log = [];
  const config = { publicOrigin: null, siteOrigin: null };

  const send = (res, answer) => {
    if (answer.base64 !== undefined) { res.writeHead(answer.status ?? 200, { "content-type": answer.type ?? "application/octet-stream", ...CORS, ...(answer.headers ?? {}) }); return res.end(Buffer.from(answer.base64, "base64")); }
    if (answer.html !== undefined) { res.writeHead(answer.status ?? 200, { "content-type": "text/html; charset=utf-8", ...CORS, ...(answer.headers ?? {}) }); return res.end(answer.html); }
    const text = typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body ?? null);
    res.writeHead(answer.status ?? 200, { "content-type": typeof answer.body === "string" ? "text/plain" : "application/json", ...CORS, ...(answer.headers ?? {}) });
    res.end(answer.status === 204 ? undefined : text);
  };

  const server = http.createServer(async (req, res) => {
    try { await handle(req, res); } catch (e) { if (!res.headersSent) res.writeHead(500, { ...CORS, "content-type": "application/json" }); res.end(JSON.stringify({ message: "overlay: " + String(e?.stack ?? e).slice(0, 600) })); }
  });
  const handle = async (req, res) => {
    const raw = await readBody(req);
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/__flow/")) {
      const sub = u.pathname.slice("/__flow/".length);
      if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
      let b = {}; try { b = raw.length ? JSON.parse(raw.toString()) : {}; } catch {  }
      if (sub === "config" && req.method === "POST") { Object.assign(config, b); return send(res, { body: config }); }
      if (sub === "answer") {
        if (req.method === "POST") { if (![].concat(b.match ?? []).length || [].concat(b.match).some((part) => typeof part !== "string" || !part)) return send(res, { status: 400, body: { message: "match is required: a part of the address, or a list of parts that must all be in it" } }); overrides.push({ ...b, times: b.times ?? Infinity }); }
        else if (req.method === "DELETE") overrides = [];
        return send(res, { body: { overrides: overrides.map((o) => ({ ...o, times: o.times === Infinity ? "always" : o.times })) } });
      }
      if (sub === "log") { const out = log; if (req.method === "DELETE") log = []; return send(res, { body: out }); }
      return send(res, { status: 404, body: { message: "unknown flow endpoint" } });
    }

    if (u.pathname === "/__health") return send(res, { body: { ok: true, overlay: true } });
    const ready = await Promise.race([whenReady.then(() => true), new Promise((r) => setTimeout(() => r(false), 45000))]);
    if (!ready) return send(res, { status: 503, body: { message: "overlay: the fake behind it did not come up" } });
    const text = raw.toString();
    let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    let userId = null; try { userId = JSON.parse(Buffer.from((req.headers.authorization || "").split(".")[1] ?? "", "base64url").toString()).sub ?? null; } catch {  }
    const call = { method: req.method, url: req.url, path: u.pathname, search: u.search, headers: req.headers, raw, body: text, json, config, upstream, userId, self: "http://127.0.0.1:" + port };
    if (req.method !== "OPTIONS") log.push({ at: Date.now(), method: req.method, url: req.url.slice(0, 400), path: u.pathname, body: text.slice(0, 20000), json });

    if (req.method !== "OPTIONS") {
      const hit = overrides.find((o) => o.times > 0 && urlHasAll(req.url, o.match) && (!o.method || o.method === req.method));
      if (hit) { hit.times--; return send(res, hit); }
      for (const make of defaults) { const a = await make(call); if (a) return send(res, a); }
    }

    const target = new URL(upstream + req.url);
    const up = http.request({ host: target.hostname, port: target.port, path: target.pathname + target.search, method: req.method, headers: { ...req.headers, host: target.host }, timeout: 30000 }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("timeout", () => up.destroy(new Error("upstream timeout")));
    up.on("error", (e) => { if (!res.headersSent) res.writeHead(502, CORS); res.end(JSON.stringify({ message: "fake upstream: " + e.message })); });
    up.end(raw);
  };

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({
      port, origin: "http://127.0.0.1:" + port, config,
      close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    }));
  });
}
