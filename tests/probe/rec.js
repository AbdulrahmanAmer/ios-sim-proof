(function () {
  var name = function (e) {
    if (!e || !e.tagName) return String(e && e.nodeName);
    var label = e.getAttribute("aria-label") || (e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.getAttribute("href") ? "[href=" + e.getAttribute("href") + "]" : "") + " '" + label + "'";
  };
  var send = function (type, event) {
    var x = event && event.clientX, y = event && event.clientY;
    var line = JSON.stringify({
      at: Math.round(performance.now()), type: type, x: x === undefined ? null : Math.round(x), y: y === undefined ? null : Math.round(y),
      target: event && event.target && event.target.tagName ? name(event.target) : null,
      under: x === undefined ? null : name(document.elementFromPoint(x, y)),
      path: location.pathname, history: history.length, startFilm: !!document.getElementById("boot")
    });
    console.debug("PROBE " + line);
    try { fetch("http://127.0.0.1:9109/e", { method: "POST", body: line, keepalive: true, mode: "no-cors" }); } catch (e) {}
  };
  ["pointerdown", "pointerup", "click"].forEach(function (type) { document.addEventListener(type, function (event) { send(type, event); }, true); });
  window.addEventListener("popstate", function () { send("popstate"); });
  window.addEventListener("pageshow", function () { send("pageshow"); });
})();
