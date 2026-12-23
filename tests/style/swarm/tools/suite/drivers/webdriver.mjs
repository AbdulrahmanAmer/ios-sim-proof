import fs from "node:fs";
import path from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W3C_ELEMENT = "element-6066-11e4-a52e-4f735466cecf";

export const COLLECTOR_SOURCE = `(function () {
  if (window.__suiteLogs) return;
  var L = window.__suiteLogs = { console: [], exceptions: [], requests: [], early: true };
  var str = function (a) { try { return typeof a === 'string' ? a : (a && a.stack) || JSON.stringify(a); } catch (e) { return String(a); } };
  var ce = console.error; console.error = function () { L.console.push(Array.prototype.map.call(arguments, str).join(' ').slice(0, 300)); return ce.apply(console, arguments); };
  window.addEventListener('error', function (e) { L.exceptions.push(String(e.message || (e.error && e.error.stack) || 'error').slice(0, 300)); }, true);
  window.addEventListener('unhandledrejection', function (e) { L.exceptions.push(('unhandled rejection: ' + str(e.reason)).slice(0, 300)); });
  var f = window.fetch;
  if (f) window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input), method = (init && init.method) || (input && input.method) || 'GET';
    return f.apply(this, arguments).then(function (r) { L.requests.push({ url: new URL(url, location.href).href, method: method, status: r.status, failed: null }); return r; },
      function (err) { L.requests.push({ url: new URL(url, location.href).href, method: method, status: null, failed: String(err && err.message || err) }); throw err; });
  };
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { var self = this; this.addEventListener('loadend', function () { L.requests.push({ url: new URL(u, location.href).href, method: m, status: self.status || null, failed: self.status ? null : 'xhr failed' }); }); return open.apply(this, arguments); };
})()`;
const INSTALL_LATE = `var had = !!window.__suiteLogs; ${COLLECTOR_SOURCE}; if (!had) window.__suiteLogs.early = false; return true;`;
const PULL = `var L = window.__suiteLogs || { console: [], exceptions: [], requests: [], early: false };
  var seen = {}; L.requests.forEach(function (r) { seen[r.url] = 1; });
  var extra = (performance.getEntriesByType('resource') || []).filter(function (e) { return !seen[e.name]; })
    .map(function (e) { return { url: e.name, method: 'GET', status: e.responseStatus || null, failed: (e.responseStatus === 0 && e.duration === 0) ? 'failed' : null }; });
  return { console: L.console.slice(), exceptions: L.exceptions.slice(), requests: L.requests.concat(extra), early: L.early };`;

export const ERROR_TEXT = "function (e) { var head = String(e); var stack = e && e.stack ? String(e.stack) : ''; return stack.indexOf(head) === 0 ? stack : head + (stack ? '\\n' + stack : ''); }";
export const asyncScript = (expression) => "var cb = arguments[arguments.length - 1]; var text = " + ERROR_TEXT + ";" +
  "try { Promise.resolve((" + expression + ")).then(function (v) { cb({ v: v === undefined ? null : v }); }, function (e) { cb({ e: text(e) }); }); } catch (e) { cb({ e: text(e) }); }";
export const SCROLL_TO_CENTRE = "var e = document.querySelector(arguments[0]); if (e) e.scrollIntoView({ block: 'center', inline: 'center' }); return !!e;";

const LISTEN = "var e = document.querySelector(arguments[0]); window.__heard = []; if (e) e.addEventListener('input', function (ev) { window.__heard.push(String(ev.data)); }); return !!e;";
const HELD = "var e = document.querySelector(arguments[0]); return { value: e ? e.value : null, heard: window.__heard || [] };";
const TYPE_TRIES = 3;

class Wire {
  constructor(base) { this.base = base.replace(/\/$/, ""); this.session = null; }
  async call(method, p, body, ms = 60000) {
    const res = await fetch(this.base + p, { method, headers: { "content-type": "application/json; charset=utf-8" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const text = await res.text(); let j; try { j = JSON.parse(text); } catch { throw new Error("webdriver " + method + " " + p + ": not JSON (" + res.status + "): " + text.slice(0, 120)); }
    if (!res.ok || (j.value && j.value.error)) throw new Error("webdriver " + method + " " + p + ": " + (j.value?.error ?? res.status) + ": " + String(j.value?.message ?? "").slice(0, 200));
    return j.value;
  }
  s(p) { return "/session/" + this.session + p; }
}

export async function launch({ url, caps = {}, inApp = false, newSessionTimeoutMs = 240000 } = {}) {
  if (!url) throw new Error("webdriver: --wd-url is required");
  const wire = new Wire(url);
  const created = await wire.call("POST", "/session", { capabilities: { alwaysMatch: caps } }, newSessionTimeoutMs);
  wire.session = created.sessionId;
  let current = null;
  return {
    sessionId: wire.session, endpoint: url, caps: created.capabilities,
    open: async () => { if (current) throw new Error("webdriver: one page at a time (the session is one window); close the open page first"); current = makePage(wire, inApp, () => { current = null; }); return current; },
    close: async () => { try { await wire.call("DELETE", "/session/" + wire.session, undefined, 30000); } catch {} },
  };
}

function makePage(wire, inApp, onClose) {
  const inits = [];
  const logs = { console: [], exceptions: [], requests: [], early: false };
  const raw = async (script, args = [], ms = 60000) => wire.call("POST", wire.s("/execute/sync"), { script, args }, ms);
  const sync = (v) => { for (const k of ["console", "exceptions", "requests"]) { logs[k].length = 0; logs[k].push(...v[k]); } logs.early = v.early; };
  const ev = async (expression, ms = 30000) => {
    const r = await wire.call("POST", wire.s("/execute/async"), { script: asyncScript(expression), args: [] }, ms);
    if (r && r.e) throw new Error("page eval: " + r.e.slice(0, 300));
    try { sync(await raw(PULL, [], 10000)); } catch {}
    return r.v;
  };
  const navigate = (u) => wire.call("POST", wire.s("/url"), { url: u }, 60000);
  const page = {
    logs,
    init: async (source) => { inits.push(source); },
    reroute: async (from, to) => { if (from !== to) throw new Error("webdriver: cannot re-route " + from + " to " + to + " (no Fetch domain); build the bundle for the fake's origin"); },
    viewport: async (w, h) => { try { await wire.call("POST", wire.s("/window/rect"), { width: w, height: h }, 15000); } catch (e) { logs.viewportNote = "not applied: " + e.message.slice(0, 100); } },
    goto: async (u) => {
      for (const k of ["console", "exceptions", "requests"]) logs[k].length = 0;
      const target = new URL(u);
      if (inApp) {
        await raw("location.reload()", [], 15000).catch(() => {}); await sleep(1500);
        for (const s of inits) await raw(s);
        await raw("location.reload()", [], 15000).catch(() => {}); await sleep(1500);
        await raw("history.pushState({}, '', arguments[0]); window.dispatchEvent(new PopStateEvent('popstate')); return true;", [target.pathname + target.search + target.hash]);
      } else {
        if (inits.length) { await navigate(target.origin + "/__init.txt"); for (const s of inits) await raw(s); }
        await navigate(u);
      }
      await raw(INSTALL_LATE).catch(() => {});
    },
    eval: ev,
    waitFor: async (expression, ms = 15000) => { const until = Date.now() + ms; for (;;) { let v = false; try { v = await ev(expression, 5000); } catch {} if (v) return v; if (Date.now() > until) throw new Error("waitFor: not true in " + ms + " ms: " + expression.slice(0, 120)); await sleep(150); } },
    settle: async (ms = 15000, quietMs = 700, ready = null) => {
      const until = Date.now() + ms; let last = -1, since = Date.now();
      for (;;) {
        let st = null; try { st = await ev("({ ready: document.readyState, n: performance.getEntriesByType('resource').length })", 5000); } catch {}
        if (st && st.ready === "complete" && (!ready || (await ev("!!(" + ready + ")", 5000).catch(() => false)))) { if (st.n !== last) { last = st.n; since = Date.now(); } else if (Date.now() - since >= quietMs) return true; }
        if (Date.now() > until) return false; await sleep(100);
      }
    },
    click: async (css) => { for (const until = Date.now() + 15000; ;) { try { await find(wire, css); break; } catch (e) { if (Date.now() > until) throw e; await sleep(200); } } await raw(SCROLL_TO_CENTRE, [css], 15000); const el = await find(wire, css); await wire.call("POST", wire.s("/element/" + el + "/click"), {}, 15000); },
    type: async (css, text) => {
      for (let n = 1; ; n++) {
        const el = await find(wire, css);
        await wire.call("POST", wire.s("/element/" + el + "/clear"), {}, 15000);
        await raw(LISTEN, [css], 15000);
        await wire.call("POST", wire.s("/element/" + el + "/value"), { text }, 15000);
        const { value, heard } = await raw(HELD, [css], 15000);
        if (value === text) return;
        const said = "typed '" + text + "', the page heard '" + heard.join("") + "', the field holds '" + value + "'";
        if (heard.join("") === text) throw new Error("the page lost what was typed: " + said);
        console.log("       webdriver: " + said + " (try " + n + " of " + TYPE_TRIES + ")");
        if (n === TYPE_TRIES) throw new Error("the browser's driver did not deliver the keys: " + said);
      }
    },
    screenshot: async (file) => { const b64 = await wire.call("GET", wire.s("/screenshot"), undefined, 30000); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(b64, "base64")); },
    close: async () => { try { await raw("try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true;", [], 10000); } catch {} onClose(); },
  };
  return page;
}

async function find(wire, css) {
  let r;
  try { r = await wire.call("POST", wire.s("/element"), { using: "css selector", value: css }, 15000); } catch (e) { throw new Error("nothing matches " + css + " (" + e.message.slice(0, 80) + ")"); }
  return r[W3C_ELEMENT] ?? Object.values(r)[0];
}
