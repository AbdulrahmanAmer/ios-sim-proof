import fs from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BACKEND = "https://fake.aleef.test";
const SUPPORT = "/support-attachments/";
const CATALOGUE = JSON.parse(fs.readFileSync(new URL("../catalogue.json", import.meta.url), "utf8"));

function filePart(body, type) {
  const boundary = /boundary=([^;]+)/.exec(type ?? "")?.[1];
  if (!boundary) return { bytes: body, type: type ?? "application/octet-stream" };
  const text = body.toString("latin1");
  for (const part of text.split("--" + boundary)) {
    const at = part.indexOf("\r\n\r\n");
    if (at < 0 || !/filename=/.test(part.slice(0, at))) continue;
    return { bytes: Buffer.from(part.slice(at + 4, part.lastIndexOf("\r\n")), "latin1"), type: /content-type: *([^\r\n]+)/i.exec(part.slice(0, at))?.[1] ?? "application/octet-stream" };
  }
  return { bytes: Buffer.alloc(0), type: "application/octet-stream" };
}

export async function makeGate(_url, proxyOrigin) {
  const attached = new Map();
  const gate = { mode: { delay: 0, status: 0 }, seen: [], log: [], cuts: new Map(), trace: [] };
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
    const at = path.indexOf(SUPPORT);
    if (at > 0 && method !== "OPTIONS" && !(plant && path.includes(plant))) {
      const name = decodeURIComponent(path.slice(at + SUPPORT.length));
      if (path.startsWith("/storage/v1/object/sign/") && method === "POST") return json({ signedURL: "/object/sign/support-attachments/" + name + "?token=ci" });
      if (method === "GET" || method === "HEAD") {
        const file = attached.get(name);
        return file ? { status: 200, headers: { "content-type": file.type }, body: file.bytes } : json({ message: "no such object" }, 404);
      }
      attached.set(name, filePart(body, headers["content-type"]));
      return json({ Key: "support-attachments/" + name, Id: "00000000-0000-4000-8000-000000000000" });
    }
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
      const outHeaders = asked.original ? { ...answer.headers, "x-cutout-image": encodeURIComponent(BACKEND + "/storage/v1/object/public/pet-images/" + asked.original) } : answer.headers;
      return { ...answer, headers: outHeaders, body: mask };
    }
    return forward(method, pathAndQuery, headers, body);
  }

  async function answerRequest(method, pathAndQuery, headers, body) {
    const cors = { "access-control-allow-origin": headers.origin ?? "https://localhost", "access-control-allow-credentials": "true", "access-control-allow-headers": headers["access-control-request-headers"] ?? "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "content-range, x-cutout-source, x-cutout-image" };
    const r = method === "OPTIONS" ? { status: 204, headers: {}, body: Buffer.alloc(0) } : await route(method, pathAndQuery, headers, body);
    gate.log.push(method + " " + pathAndQuery.split("?")[0].slice(0, 90) + " " + r.status);
    const asked = pathAndQuery.split("?")[0];
    if (method !== "OPTIONS" && /\/cutouts\/|pet_cutouts|\/originals\//.test(asked)) {
      const record = asked.includes("pet_cutouts") ? " " + String(method === "GET" ? r.body : body).replace(/[0-9a-f-]{36}/g, "ID").replace(/"thumb":"[^"]*"/g, "").replace(/"(box|head|metrics)":(\[[^\]]*\]|\{[^}]*\}),?/g, "").slice(0, 320) : "";
      gate.trace.push(method + " " + asked.split("/").slice(-2).join("/").replace(/[0-9a-f-]{36}/g, "ID").slice(-60) + " " + r.status + " " + (r.headers["content-type"] ?? "-") + " " + r.body.length + (method === "POST" ? " sent " + body.length : "") + record);
    }
    return { status: r.status, headers: { ...r.headers, ...cors }, body: r.body };
  }

  const BLOBS = "if (!window.__blobShim) { window.__blobShim = 1; const real = window.fetch; const b64 = (buf) => { const u = new Uint8Array(buf); let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(t); }; window.fetch = async (input, init) => init && init.body instanceof Blob ? (/cutouts/.test(String(input?.url ?? input)) && console.warn('[pet-cutout] lane: blob to upload ' + init.body.size + ' ' + init.body.type), real(input, { ...init, headers: (() => { const h = new Headers(init.headers); if (!h.has('content-type') && init.body.type) h.set('content-type', init.body.type); h.set('x-lane-b64', '1'); return h; })(), body: await init.body.arrayBuffer().then((a) => { const t = b64(a); if (/cutouts/.test(String(input?.url ?? input))) console.warn('[pet-cutout] lane: bytes read ' + a.byteLength + ', text ' + t.length); return t; }) })) : init && init.body instanceof FormData ? (async () => { const packed = new Response(init.body); const h = new Headers(init.headers); h.set('content-type', packed.headers.get('content-type')); h.set('x-lane-b64', '1'); return real(input, { ...init, headers: h, body: b64(await packed.arrayBuffer()) }); })() : real(input, init); } 1";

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
          const raw = q.postDataEntries?.length ? Buffer.concat(q.postDataEntries.map((e) => Buffer.from(e.bytes ?? "", "base64"))) : Buffer.from(q.postData ?? "");
          const body = headers["x-lane-b64"] ? Buffer.from(raw.toString("latin1"), "base64") : raw;
          if (/cutouts/.test(u.pathname) && q.method === "POST") gate.trace.push("POSTDATA hasPostData " + q.hasPostData + " postData " + (q.postData?.length ?? "none") + " entries " + JSON.stringify((q.postDataEntries ?? []).map((e) => e.bytes?.length ?? "none")) + " b64 " + (headers["x-lane-b64"] ?? "none"));
          const r = await answerRequest(q.method, u.pathname + u.search, headers, body);
          send("Fetch.fulfillRequest", { requestId, responseCode: r.status, responseHeaders: Object.entries(r.headers).map(([name, value]) => ({ name, value })), body: r.body.toString("base64") });
        } catch (e) {
          gate.log.push("failed " + u.pathname + " " + e.message);
          send("Fetch.failRequest", { requestId, errorReason: "ConnectionRefused" });
        }
      };
      ws.onerror = () => reject(new Error("DevTools socket error"));
      ws.onopen = () => { clearTimeout(timer); send("Network.enable", { maxPostDataSize: 10485760 }); send("Fetch.enable", { patterns: [{ urlPattern: BACKEND + "/*" }] }); };
    });
  }
  return { gate, demo: null, sbOrigin: BACKEND, startFulfiller, BLOBS };
}
