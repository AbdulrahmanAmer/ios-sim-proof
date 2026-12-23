/* Aleef Pal Clinic startup watchdog. No network calls or personal data collected.
 * This tiny non-module script executes before Vite's entry module. It makes
 * empty-root failures visible and leaves short, non-sensitive browser QA hints.
 * Successful boots are unchanged; timer checks the DOM only after 15 seconds.
 */
(function () {
  "use strict";
  var state = {
    phase: "document-start",
    errorKind: "NONE",
    assetErrors: 0,
    displayed: false
  };
  window.__ALEEF_CLINIC_BOOT__ = state;
  // Mirror only safe diagnostic values for browser QA without reading sessions.
  Object.keys(state).forEach(function (key) {
    var value = state[key];
    var attr = "data-clinic-boot-" + key.toLowerCase();
    document.documentElement.setAttribute(attr, String(value));
    Object.defineProperty(state, key, {
      enumerable: true,
      get: function () { return value; },
      set: function (next) {
        value = next;
        document.documentElement.setAttribute(attr, String(next));
      }
    });
  });
  if ("serviceWorker" in navigator) {
    document.documentElement.setAttribute("data-clinic-sw-controlled", String(Boolean(navigator.serviceWorker.controller)));
  }
  if ("caches" in window) {
    caches.keys().then(function (names) {
      document.documentElement.setAttribute("data-clinic-cache-count", String(names.length));
    }).catch(function () {});
  }


  window.addEventListener("error", function (event) {
    var node = event && event.target;
    if (node && node !== window && node.tagName) {
      var tag = String(node.tagName).toUpperCase();
      if (tag === "SCRIPT" || (tag === "LINK" && node.rel === "stylesheet")) {
        state.assetErrors += 1;
        state.errorKind = "ASSET_LOAD";
      }
    } else {
      state.errorKind = "JS_RUNTIME";
      var message = String(event.message || "");
      var safe = message.match(/Cannot access '[A-Za-z0-9_$]+' before initialization|Cannot read properties of (?:undefined|null)|[A-Za-z0-9_$]+ is not a function/);
      if (safe && !document.documentElement.hasAttribute("data-clinic-first-error")) {
        document.documentElement.setAttribute("data-clinic-first-error", safe[0]);
      }
    }
  }, true);
  window.addEventListener("unhandledrejection", function () {
    state.errorKind = "PROMISE_REJECTION";
  });

  function showFailureIfEmpty() {
    if (state.displayed) return;
    var root = document.getElementById("root");
    if (!root || root.firstElementChild) return;
    state.displayed = true;

    var wrap = document.createElement("section");
    wrap.id = "aleef-clinic-boot-failure";
    wrap.setAttribute("role", "alert");
    wrap.style.cssText = "max-width:420px;margin:12vh auto;padding:24px;font:16px/1.5 system-ui,sans-serif;color:#12332f;background:#fff;border:1px solid #cbd5d1;border-radius:16px;text-align:center;";
    var title = document.createElement("h1");
    title.textContent = "Aleef Pal Clinics could not finish loading";
    title.style.cssText = "font-size:20px;font-weight:700;margin:0 0 12px;";
    var detail = document.createElement("p");
    detail.textContent = "Please reload. If this happens again, tell support the diagnostic code below.";
    var code = document.createElement("p");
    code.textContent = "Startup: " + state.phase + " / " + (state.errorKind === "NONE" ? "EMPTY_ROOT" : state.errorKind);
    code.style.cssText = "font:12px/1.5 monospace;color:#475569;word-break:break-word;";
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Reload app";
    retry.style.cssText = "padding:12px 20px;border:0;border-radius:10px;background:#0dbaa4;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer;";
    retry.addEventListener("click", function () { window.location.reload(); });
    wrap.appendChild(title);
    wrap.appendChild(detail);
    wrap.appendChild(code);
    wrap.appendChild(retry);
    root.appendChild(wrap);
  }

  window.setTimeout(showFailureIfEmpty, 15000);
})();
