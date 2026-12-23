import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

export const AGENT_FILE = "suite-agent.js";
export const AGENT_PAGE = "suite-agent.html";
export const AGENT_PAGE_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/' + AGENT_FILE + '"></script><title>suite</title></head><body></body></html>\n';
export const OUTSIDE_APP = "outside the app";
const NAVIGATED = "the page navigated away before it answered";
const HOLD_MS = 20000;
const GRACE_MS = 5000;

function agent(options) {
  if (window.top !== window || window.__suiteAgent) return;
  var NAME = "suite-agent:", FLAG = "suite-agent", LOGS = ["console", "exceptions", "requests"];
  var native = location.protocol === "capacitor:";
  var flag = function (set) { try { if (set) sessionStorage.setItem(FLAG, "1"); return sessionStorage.getItem(FLAG) === "1"; } catch (e) { return false; } };
  var named = window.name.indexOf(NAME) === 0;
  if (!(options.forced || native || named || location.pathname === "/suite-agent.html" || flag(false))) return;
  if (!named) window.name = NAME + '{"inits":[]}';
  if (!native) flag(true);
  window.__suiteAgent = true;
  if (performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(4000);
  JSON.parse(window.name.slice(NAME.length)).inits.forEach(function (source) { (0, eval)(source); });

  var channelOrigin = "http://127.0.0.1:" + options.port;
  var channel = window.fetch.bind(window);
  var inflight = 0, lastNetwork = performance.now(), lastChange = performance.now();
  var began = function () { inflight++; lastNetwork = performance.now(); };
  var ended = function () { inflight--; lastNetwork = performance.now(); };
  var appFetch = window.fetch;
  window.fetch = function () {
    began();
    return appFetch.apply(this, arguments).then(function (r) { ended(); return r; }, function (e) { ended(); throw e; });
  };
  var send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    began();
    this.addEventListener("loadend", ended, { once: true });
    return send.apply(this, arguments);
  };
  new MutationObserver(function () { lastChange = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
  var evaluate = function (code) { return Promise.resolve().then(function () { return (0, eval)(code); }); };
  var text = function (e) { var head = String(e), stack = e && e.stack ? String(e.stack) : ""; return stack.indexOf(head) === 0 ? stack : head + (stack ? "\n" + stack : ""); };
  var logs = function () {
    var seen = {}, all = window.__suiteLogs || { console: [], exceptions: [], requests: [], early: false };
    var ours = function (r) { return r.url.indexOf(channelOrigin) !== 0; };
    all.requests.forEach(function (r) { seen[r.url] = 1; });
    var extra = performance.getEntriesByType("resource").filter(function (e) { return !seen[e.name]; }).map(function (e) {
      var lost = e.responseStatus === 0 && e.duration === 0 && e.name.indexOf("http") === 0;
      return { url: e.name, method: "GET", status: e.responseStatus || null, failed: lost ? "failed" : null };
    });
    var out = { early: all.early };
    LOGS.forEach(function (k) { out[k] = all[k].slice(); });
    out.requests = out.requests.concat(extra).filter(ours);
    return out;
  };
  var waitFor = async function (cmd) {
    for (var until = performance.now() + cmd.ms; ;) {
      var value = null;
      try { value = await evaluate(cmd.code); } catch (e) {}
      if (value || performance.now() > until) return value || null;
      await sleep(150);
    }
  };
  var pictures = function () { return Array.prototype.some.call(document.images, function (i) { return !i.complete && i.loading !== "lazy"; }); };
  var settle = async function (cmd) {
    for (var until = performance.now() + cmd.ms; ;) {
      var now = performance.now(), ready = true;
      try { ready = !cmd.ready || !!(await evaluate(cmd.ready)); } catch (e) { ready = false; }
      if (ready && document.readyState === "complete" && inflight === 0 && !pictures() && now - lastNetwork >= cmd.quiet && now - lastChange >= cmd.quiet) return true;
      if (now > until) return false;
      await sleep(100);
    }
  };
  var focusable = 'input, textarea, select, button, a[href], [tabindex], [contenteditable="true"]';
  var click = async function (cmd) {
    var target = document.querySelector(cmd.css);
    if (!target) throw new Error("click: nothing matches " + cmd.css);
    target.scrollIntoView({ block: "center", behavior: "instant" });
    var box, x, y, reached = false, since = performance.now();
    for (var still = 0; still < 2 && performance.now() - since < 3000;) {
      var was = box;
      box = target.getBoundingClientRect(); x = box.x + box.width / 2; y = box.y + box.height / 2;
      var on = document.elementFromPoint(x, y);
      reached = target.contains(on);
      still = reached && was && was.x === box.x && was.y === box.y ? still + 1 : 0;
      if (still < 2) await sleep(40);
    }
    var waited = Math.round(performance.now() - since);
    var touch = matchMedia("(pointer: coarse)").matches, kind = touch ? "touch" : "mouse";
    var at = function (fallback) { return document.elementFromPoint(x, y) || fallback; };
    var fire = function (on, type, buttons, extra) {
      var init = Object.assign({ bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: buttons, detail: 1 }, extra);
      var pointer = type.indexOf("pointer") === 0;
      return on.dispatchEvent(pointer ? new PointerEvent(type, Object.assign(init, { pointerId: 1, pointerType: kind, isPrimary: true, detail: 0 })) : new MouseEvent(type, init));
    };
    var down = at(target);
    if (!touch) { fire(down, "pointermove", 0); fire(down, "mousemove", 0, { detail: 0 }); }
    fire(down, "pointerdown", 1);
    if (fire(down, "mousedown", 1)) {
      var takes = down.closest(focusable);
      if (takes && (!touch || takes.matches("input, textarea, select"))) takes.focus({ preventScroll: true });
      else if (!takes && document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    }
    await sleep(30);
    var up = at(down);
    fire(up, "pointerup", 0);
    fire(up, "mouseup", 0);
    var hit = down;
    while (hit && !hit.contains(up)) hit = hit.parentElement;
    var sent = !!hit && hit.isConnected;
    if (sent) fire(hit, "click", 0);
    var name = function (e) { return e ? e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " '" + (e.textContent || "").trim().slice(0, 30) + "'" : "nothing"; };
    return { path: location.pathname, target: name(target), pressed: name(down), clicked: sent ? name(hit) : "nothing", reached: reached, waited: waited, focus: document.hasFocus(), kind: kind };
  };
  var type = async function (cmd) {
    var field = document.querySelector(cmd.css);
    if (!field) throw new Error("type: nothing matches " + cmd.css);
    field.focus();
    if (field.select) field.select();
    if (document.execCommand("insertText", false, cmd.text) && field.value === cmd.text) return true;
    var proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(field, cmd.text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  };
  var KINDS = { eval: function (cmd) { return evaluate(cmd.code); }, waitFor: waitFor, settle: settle, click: click, type: type };
  var perform = function (cmd) {
    var late = sleep(cmd.limit).then(function () { throw new Error("no answer in " + cmd.limit + " ms"); });
    return Promise.race([KINDS[cmd.kind](cmd), late]).then(
      function (v) { return { id: cmd.id, value: v === undefined ? null : v, logs: logs() }; },
      function (e) { return { id: cmd.id, error: text(e).slice(0, 400), logs: logs() }; });
  };
  var go = function (cmd) {
    window.name = NAME + JSON.stringify({ inits: cmd.inits });
    var url = new URL(cmd.path, location.origin === "null" ? location.href : location.origin).href;
    if (url.split("#")[0] === location.href.split("#")[0]) { history.replaceState(null, "", url); location.reload(); }
    else location.assign(url);
  };
  var doc, born;
  var ask = function (mine, result) {
    if (mine !== doc) return;
    var body = JSON.stringify({ doc: mine, born: born, native: native, href: location.href, result: result });
    channel(channelOrigin + "/agent", { method: "POST", headers: { "content-type": "text/plain" }, body: body, cache: "no-store", keepalive: result !== null && body.length < 60000 })
      .then(function (r) { return r.json(); })
      .then(function (cmd) {
        if (mine !== doc || cmd.kind === "stop") return;
        if (cmd.kind === "goto") return go(cmd);
        if (cmd.kind === "idle" || cmd.kind === "taken") return ask(mine, null);
        perform(cmd).then(function (answer) { ask(mine, answer); });
      }, function () { setTimeout(function () { ask(mine, result); }, 400); });
  };
  var enter = function () {
    born = Date.now();
    doc = born + "-" + Math.random().toString(36).slice(2);
    ask(doc, null);
  };
  window.addEventListener("pageshow", function (e) { if (e.persisted) enter(); });
  enter();
}

export const agentSource = ({ port, forced = false }) => "(" + agent.toString() + ")(" + JSON.stringify({ port: Number(port), forced }) + ");\n";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "cache-control": "no-store" };

export async function openChannel(port) {
  let current = null, waiting = null, pending = null, acceptFrom = 0;
  const arrivals = new Set();
  const reply = (res, body) => { if (res.writableEnded || res.destroyed) return; res.writeHead(200, { ...CORS, "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const flush = () => {
    if (!waiting || !pending || pending.sentTo === waiting) return;
    const res = waiting;
    waiting = null;
    pending.sentTo = res;
    reply(res, pending.command);
  };
  const finish = (settle) => { const p = pending; pending = null; clearTimeout(p.timer); settle(p); };
  const receive = (body, res) => {
    if (body.doc !== current?.doc) {
      if (body.born < acceptFrom || (current && body.born < current.born)) return reply(res, { kind: "stop" });
      if (waiting) reply(waiting, { kind: "stop" });
      waiting = null;
      current = body;
      if (pending) finish((p) => (p.command.kind === "goto" ? p.resolve({ value: true }) : p.reject(new Error(NAVIGATED))));
      for (const arrived of arrivals) arrived(body);
    }
    current.seen = Date.now();
    if (body.result) {
      if (pending && body.result.id === pending.command.id) finish((p) => p.resolve(body.result));
      return reply(res, { kind: "taken" });
    }
    if (waiting) reply(waiting, { kind: "idle" });
    waiting = res;
    const hold = setTimeout(() => { if (waiting === res) { waiting = null; reply(res, { kind: "idle" }); } }, HOLD_MS);
    res.on("close", () => { clearTimeout(hold); if (waiting === res) waiting = null; });
    flush();
  };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    try { for await (const part of req) raw += part; } catch { return; }
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (req.method === "GET" && req.url === "/" + AGENT_FILE) { res.writeHead(200, { ...CORS, "content-type": "text/javascript" }); return res.end(agentSource({ port, forced: true })); }
    if (req.method !== "POST" || req.url !== "/agent") { res.writeHead(404, CORS); return res.end(); }
    let body;
    try { body = JSON.parse(raw); } catch { res.writeHead(400, CORS); return res.end(); }
    receive(body, res);
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return {
    get page() { return current; },
    get listening() { return waiting !== null; },
    forget: () => { acceptFrom = Date.now(); if (waiting) reply(waiting, { kind: "stop" }); waiting = null; current = null; },
    arrival: (ms) => new Promise((resolve) => {
      const done = (v) => { clearTimeout(timer); arrivals.delete(done); resolve(v); };
      const timer = setTimeout(() => done(null), ms);
      arrivals.add(done);
    }),
    command: (kind, args, ms) => new Promise((resolve, reject) => {
      if (pending) return reject(new Error("inpage: '" + kind + "' was sent while '" + pending.command.kind + "' is still running"));
      const timer = setTimeout(() => { pending = null; reject(new Error("inpage: no answer from the page to '" + kind + "' in " + (ms + GRACE_MS) + " ms")); }, ms + GRACE_MS);
      pending = { command: { ...args, kind, id: randomUUID(), limit: ms }, resolve, reject, timer, sentTo: null };
      flush();
    }),
    close: () => new Promise((resolve) => { if (waiting) reply(waiting, { kind: "idle" }); server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const runCommand = (argv, ms) => new Promise((resolve, reject) => execFile(argv[0], argv.slice(1), { timeout: ms, windowsHide: true }, (e, stdout, stderr) => (e ? reject(new Error(argv.slice(0, 3).join(" ") + ": " + String(stderr || e.message).trim().slice(0, 200))) : resolve(stdout))));

export async function launch({ caps = {}, profileDir } = {}) {
  const { port, start = [], shot = null, helloMs = 60000 } = caps;
  const tapsFile = path.join(path.dirname(profileDir), "taps.jsonl");
  if (!(port > 0)) throw new Error("inpage: --wd-caps needs a port, the one the agent in the bundle was made for");
  if (!Array.isArray(start) || !start.length || !start.every(Array.isArray)) throw new Error("inpage: --wd-caps needs start, a list of commands that open the app; the next one is tried when the page does not answer");
  const channel = await openChannel(port);
  const children = [];
  const logFile = path.join(path.dirname(profileDir), "app-console.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const begin = (argv) => {
    const sink = fs.openSync(logFile, "a");
    const child = spawn(argv[0], argv.slice(1), { stdio: ["ignore", sink, sink], windowsHide: true });
    child.on("error", (e) => fs.appendFileSync(logFile, "start failed: " + e.message + "\n"));
    fs.closeSync(sink);
    children.push(child);
  };
  const stopChildren = () => { for (const child of children.splice(0)) if (child.exitCode === null) child.kill(); };
  const restart = async () => {
    for (const argv of start) {
      stopChildren();
      channel.forget();
      begin(argv);
      if (await channel.arrival(helloMs)) return;
    }
    throw new Error("inpage: the page never called http://127.0.0.1:" + port + " after " + start.length + " start command(s); what the app printed is in " + logFile);
  };
  const close = async () => { stopChildren(); await channel.close(); };
  try { await restart(); } catch (e) { await close(); throw e; }
  let open = false;
  return {
    endpoint: "http://127.0.0.1:" + port, caps,
    open: async () => {
      if (open) throw new Error("inpage: one page at a time; close the open page first");
      for (let i = 0; i < 50 && !channel.listening; i++) await sleep(100);
      if (!channel.listening) await restart();
      open = true;
      return makePage(channel, { shot, tapsFile, onClose: () => { open = false; } });
    },
    close,
  };
}

const CLEAR = "(function () { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem('suite-agent', '1'); return true; })()";
const CLOSE_SHEET = "(function () { var c = window.Capacitor, b = c && c.Plugins && c.Plugins.Browser; return b ? b.close().then(function () { return true; }, function () { return false; }) : false; })()";

function makePage(channel, { shot, tapsFile, onClose }) {
  const inits = [];
  const logs = { console: [], exceptions: [], requests: [], early: false };
  let site = null;
  const asSite = (url) => (site ? url.replace(/^capacitor:\/\/localhost/, site) : url);
  const keep = (seen) => {
    for (const k of ["console", "exceptions"]) logs[k].splice(0, Infinity, ...seen[k]);
    logs.requests.splice(0, Infinity, ...seen.requests.map((r) => ({ ...r, url: asSite(r.url) })));
    logs.early = seen.early;
  };
  const call = async (kind, args, ms) => {
    const answer = await channel.command(kind, args, ms);
    if (answer.logs) keep(answer.logs);
    if (answer.error) throw new Error("page eval: " + answer.error);
    return answer.value;
  };
  const again = async (kind, args, ms, otherwise) => {
    for (const until = Date.now() + ms; ;) {
      try { return await call(kind, { ...args, ms: Math.max(0, until - Date.now()) }, Math.max(1000, until - Date.now() + 2000)); }
      catch (e) { if (!e.message.includes(NAVIGATED) || Date.now() > until) { if (e.message.includes(NAVIGATED)) return otherwise; throw e; } }
    }
  };
  const visit = (where, sources) => channel.command("goto", { path: where, inits: sources }, 30000);
  const page = {
    logs,
    get native() { return channel.page?.native === true; },
    init: async (source) => { inits.push(source); },
    clearInit: async () => { inits.length = 0; },
    reroute: async (from, to) => { if (from !== to) throw new Error("inpage: cannot re-route " + from + " to " + to + "; build the bundle for the fake's origin"); },
    viewport: async () => {},
    goto: async (url) => {
      const target = new URL(url);
      site ??= target.origin;
      if (page.native && target.origin !== site) throw new Error(target.origin + " is " + OUTSIDE_APP + ": iOS opens it in the system browser, where this driver has no agent");
      for (const k of ["console", "exceptions", "requests"]) logs[k].length = 0;
      await visit(page.native ? target.pathname + target.search + target.hash : url, inits);
    },
    eval: (code, ms = 30000) => call("eval", { code }, ms),
    waitFor: async (code, ms = 15000) => {
      const value = await again("waitFor", { code }, ms, null);
      if (!value) throw new Error("waitFor: not true in " + ms + " ms: " + code.slice(0, 120));
      return value;
    },
    settle: (ms = 15000, quiet = 700, ready = null) => again("settle", { quiet, ready }, ms, false),
    click: async (css) => {
      try { fs.appendFileSync(tapsFile, JSON.stringify(await call("click", { css }, 15000)) + "\n"); }
      catch (e) { if (!e.message.includes(NAVIGATED)) throw e; }
    },
    type: (css, text) => call("type", { css, text }, 15000),
    screenshot: async (file) => {
      if (!shot) throw new Error("inpage: --wd-caps has no shot command");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await runCommand(shot.map((a) => a.replace("{file}", file)), 30000);
    },
    close: async () => {
      try {
        if (page.native) await call("eval", { code: CLOSE_SHEET }, 4000).catch(() => {});
        await visit(page.native || !site ? "/" + AGENT_PAGE : site + "/" + AGENT_PAGE, []);
        await call("eval", { code: CLEAR }, 10000);
      } finally { onClose(); }
    },
  };
  return page;
}
