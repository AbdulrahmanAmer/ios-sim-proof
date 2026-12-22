(function agent(options) {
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
})({"port":9102,"forced":false});
