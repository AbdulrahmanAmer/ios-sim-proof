(function () {
  var KEY = "app_language";
  var BACK = { en: "\u2190 Back to Aleef Pal", ar: "\u2192 العودة لأليف بال" };
  var SWITCH_TO = { en: "العربية", ar: "English" };
  var root = document.documentElement;
  var other = document.getElementById("other");
  var otherPage = other.getAttribute("href") + (/\/index\.html$/.test(location.pathname) ? "/index.html" : "/");
  var toggle = document.getElementById("toggle");
  var asked = new URLSearchParams(location.search).get("lang");
  var stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) { stored = null; }
  var known = function (value) { return value === "ar" || value === "en"; };
  var lang = [asked, stored, navigator.language.split("-")[0]].filter(known)[0] || "en";

  function show(next) {
    lang = next;
    root.lang = next;
    root.dir = next === "ar" ? "rtl" : "ltr";
    document.getElementById("en").hidden = next === "ar";
    document.getElementById("ar").hidden = next !== "ar";
    toggle.textContent = SWITCH_TO[next];
    document.getElementById("back").textContent = BACK[next];
    other.textContent = other.getAttribute("data-" + next);
    other.href = otherPage + "?lang=" + next;
  }

  toggle.onclick = function () {
    show(lang === "ar" ? "en" : "ar");
    try { localStorage.setItem(KEY, lang); } catch (e) { return; }
  };
  show(lang);
})();
