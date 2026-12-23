import fs from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BACKEND = "http://127.0.0.1:9100";
const CATALOGUE = JSON.parse(fs.readFileSync(new URL("../../android/catalogue.json", import.meta.url), "utf8"));

export async function makeGate(_url, proxyOrigin) {
  const gate = { mode: { delay: 0, status: 0 }, seen: [], log: [], cuts: new Map() };
  const plant = process.env.PLANT || "";

  async function forward(method, pathAndQuery, headers, body) {
    const kept = Object.fromEntries(Object.entries(headers).filter(([k]) => !/^(host|content-length|connection|accept-encoding)$/i.test(k)));
    const r = await fetch(proxyOrigin() + pathAndQuery, { method, headers: kept, body: ["GET", "HEAD"].includes(method) ? undefined : body, signal: AbortSignal.timeout(20000) });
    const out = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding|connection|access-control-allow-.*)$/i.test(k)));
    return { status: r.status, headers: out, body: Buffer.from(await r.arrayBuffer()) };
  }
  const json = (value, status = 200) => ({ status, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(value)) });

  async function route(method, pathAndQuery, headers, body) {
    const path = pathAndQuery.split("?")[0];
    if (method === "GET" && (path === "/rest/v1/pet_species" || path === "/rest/v1/pet_breeds")) return json(CATALOGUE[path.slice(9)]);
    if (plant && method !== "OPTIONS" && path.includes(plant)) return json({ message: "planted fault" }, 500);
    if (path === "/functions/v1/delete-my-account" && method !== "OPTIONS" && gate.deletion) return json(gate.deletion.body, gate.deletion.status);
    if (path === "/functions/v1/create-paymob-intention" && method === "POST") gate.orderRef = JSON.parse(body.toString()).orderRef;
    if (path === "/rest/v1/rpc/cancel_appointment" && method === "POST") {
      const changed = await forward("PATCH", "/rest/v1/appointments?id=eq." + JSON.parse(body.toString()).p_appointment_id, { "content-type": "application/json", prefer: "return=representation" }, JSON.stringify({ status: "cancelled" }));
      return changed;
    }
    if (path === "/rest/v1/pet_cutouts" && method === "POST") {
      const row = JSON.parse(body.toString());
      gate.cuts.set(row.pet_id, row);
      gate.seen.push({ what: "record " + row.meta.status });
    }
    if (path === "/cutout/v1/pet-mask" && method === "POST") {
      gate.seen.push({ what: "mask asked" });
      if (gate.mode.delay) await sleep(gate.mode.delay);
      if (gate.mode.status) return json({ error: "injected " + gate.mode.status }, gate.mode.status);
      const answer = await forward(method, pathAndQuery, headers, body);
      gate.seen.push({ what: "mask answered " + answer.status });
      const mask = gate.mode.empty ?? gate.mode.mask;
      if (!mask || answer.status !== 200) return answer;
      const asked = JSON.parse(body.toString());
      const named = asked.original ? { ...answer.headers, "x-cutout-image": encodeURIComponent(BACKEND + "/storage/v1/object/public/pet-images/" + asked.original) } : answer.headers;
      return { ...answer, headers: named, body: mask };
    }
    return forward(method, pathAndQuery, headers, body);
  }

  async function answerRequest(method, pathAndQuery, headers, body) {
    const cors = { "access-control-allow-origin": headers.origin ?? "https://localhost", "access-control-allow-credentials": "true", "access-control-allow-headers": headers["access-control-request-headers"] ?? "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "content-range, x-cutout-source, x-cutout-image" };
    const r = method === "OPTIONS" ? { status: 204, headers: {}, body: Buffer.alloc(0) } : await route(method, pathAndQuery, headers, body);
    gate.log.push(method + " " + pathAndQuery.split("?")[0].slice(0, 90) + " " + r.status);
    return { status: r.status, headers: { ...r.headers, ...cors }, body: r.body };
  }

  const BLOBS = "if (!window.__blobShim) { window.__blobShim = 1; const real = window.fetch; window.fetch = async (input, init) => init && init.body instanceof Blob ? real(input, { ...init, headers: (() => { const h = new Headers(init.headers); if (!h.has('content-type') && init.body.type) h.set('content-type', init.body.type); return h; })(), body: await init.body.arrayBuffer() }) : real(input, init); } 1";

  function startFulfiller(wsUrl) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let id = 0;
      const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
      const timer = setTimeout(() => reject(new Error("no DevTools connection for the fulfiller")), 10000);
      ws.onmessage = async (m) => {
        const d = JSON.parse(m.data);
        if (d.id === 1) resolve({ close: () => { try { ws.close(); } catch {} } });
        if (d.method !== "Fetch.requestPaused") return;
        const q = d.params.request, requestId = d.params.requestId, u = new URL(q.url);
        try {
          const headers = Object.fromEntries(Object.entries(q.headers).map(([k, v]) => [k.toLowerCase(), v]));
          const body = q.postDataEntries?.length ? Buffer.concat(q.postDataEntries.map((e) => Buffer.from(e.bytes ?? "", "base64"))) : Buffer.from(q.postData ?? "");
          const r = await answerRequest(q.method, u.pathname + u.search, headers, body);
          send("Fetch.fulfillRequest", { requestId, responseCode: r.status, responseHeaders: Object.entries(r.headers).map(([name, value]) => ({ name, value })), body: r.body.toString("base64") });
        } catch (e) {
          gate.log.push("failed " + u.pathname + " " + e.message);
          send("Fetch.failRequest", { requestId, errorReason: "ConnectionRefused" });
        }
      };
      ws.onerror = () => reject(new Error("DevTools socket error"));
      ws.onopen = () => { clearTimeout(timer); send("Fetch.enable", { patterns: [{ urlPattern: BACKEND + "/*" }] }); };
    });
  }
  return { gate, demo: null, sbOrigin: BACKEND, startFulfiller, BLOBS };
}
