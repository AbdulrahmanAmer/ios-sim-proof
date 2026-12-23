(function () {
  var LANGUAGE = {"key":"app_language","fallback":"en"};
  var html = document.documentElement;
  html.classList.add("boot-on", "boot-film");
  var read = function (key) { try { return localStorage.getItem(key); } catch (error) { return null; } };
  var theme = read("theme");
  var dark = theme === "dark" || (theme === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) html.classList.add("dark");
  if ((read(LANGUAGE.key) || LANGUAGE.fallback) === "ar") { html.lang = "ar"; html.dir = "rtl"; }
})();
