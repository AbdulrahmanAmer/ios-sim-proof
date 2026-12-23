/* The stored theme for the static legal pages (Terms, Privacy), read before they paint: they are plain HTML outside the
   app, so the app's theme provider (next-themes, key "theme": "light" | "dark" | "system") never runs on them.
   External on purpose: the site's CSP is script-src 'self', so an inline script would not run. */
(function () {
  var stored = null;
  try { stored = localStorage.getItem("theme"); } catch (e) { /* storage blocked: the light default stands */ }
  var dark = stored === "dark" || (stored === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.classList.add("dark");
})();
