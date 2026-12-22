const VISIBLE_TEXT = "(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.nodeValue.trim(); if (!t) continue; const e = n.parentElement; if (!e || ['SCRIPT','STYLE','NOSCRIPT','TEMPLATE'].includes(e.tagName)) continue; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue; const r = e.getBoundingClientRect(); if (r.width === 0 && r.height === 0) continue; out.push(t); } return out; })()";

export async function g1(page, { allowConsole = [], faulted = false } = {}) {
  const allowed = (s) => allowConsole.some((a) => s.includes(a));
  const bad = [...page.logs.exceptions.map((e) => "exception: " + e), ...(faulted ? [] : page.logs.console.filter((c) => !allowed(c)).map((c) => "console.error: " + c))];
  return { id: "G1", ok: bad.length === 0, detail: bad.slice(0, 3).join(" | "), items: bad };
}
export async function g2(page, { keys = [] } = {}) {
  const texts = await page.eval(VISIBLE_TEXT);
  const set = new Set(keys);
  const raw = texts.filter((t) => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(t) || /^[a-z][a-zA-Z]*:[a-z][a-z0-9_.]+$/.test(t) || set.has(t) || (t.match(/[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g) ?? []).some((w) => set.has(w)));
  return { id: "G2", ok: raw.length === 0, detail: raw.slice(0, 5).join(", "), items: raw };
}
export async function g3(page) {
  const texts = await page.eval(VISIBLE_TEXT);
  const bad = texts.filter((t) => /(^|[^A-Za-z])(undefined|NaN|null|\[object Object\]|Invalid Date)([^A-Za-z]|$)/.test(t));
  return { id: "G3", ok: bad.length === 0, detail: bad.slice(0, 5).join(" | ").slice(0, 200), items: bad };
}
export async function g4(page, { lang = "en" } = {}) {
  const h = await page.eval("({ lang: document.documentElement.lang, dir: document.documentElement.dir || getComputedStyle(document.documentElement).direction })");
  const want = { lang, dir: lang === "ar" ? "rtl" : "ltr" };
  const ok = (h.lang || "").toLowerCase().startsWith(want.lang) && h.dir === want.dir;
  return { id: "G4", ok, detail: ok ? "" : "html lang=" + h.lang + " dir=" + h.dir + ", wanted " + want.lang + " " + want.dir };
}
export async function g5(page, { width } = {}) {
  const m = await page.eval("({ sw: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0), cw: document.documentElement.clientWidth })");
  const limit = Math.min(m.cw, width ?? m.cw);
  return { id: "G5", ok: m.sw <= limit + 1, detail: m.sw <= limit + 1 ? "" : "content is " + m.sw + " px wide in a " + limit + " px screen" };
}
export async function g6(page, { allowOrigins = [], injectedFaults = [] } = {}) {
  const origin = (u) => { try { const x = new URL(u); return x.protocol === "data:" || x.protocol === "blob:" || x.protocol === "about:" ? null : x.origin.replace(/^ws/, "http"); } catch { return null; } };
  const foreign = page.logs.requests.filter((r) => { const o = origin(r.url); return o && !allowOrigins.includes(o); }).map((r) => "foreign " + r.method + " " + r.url.slice(0, 90));
  const failed = page.logs.requests.filter((r) => { const o = origin(r.url); return o && allowOrigins.includes(o) && (r.failed && r.failed !== "net::ERR_ABORTED" || r.status >= 400) && !injectedFaults.some((f) => [].concat(f).every((part) => r.url.includes(part))); }).map((r) => (r.status || r.failed) + " " + r.url.replace(/[?#].*/, "").slice(0, 90));
  const bad = [...foreign, ...failed];
  return { id: "G6", ok: bad.length === 0, detail: [...new Set(bad)].slice(0, 4).join(" | "), items: [...new Set(bad)] };
}
const VISIBLE_BY = (sel) => "[...document.querySelectorAll(" + JSON.stringify(sel) + ")].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; }).map((e) => e.textContent.replace(/\\s+/g, ' ').trim())";
export async function heading(page, expected, selector) {
  const sel = selector || 'h1, [role="heading"][aria-level="1"]';
  const found = await page.eval(VISIBLE_BY(sel));
  const list = found.slice(0, 3).map((f) => "'" + f.slice(0, 60) + "'").join(" / ");
  if (found.length === 0) return { id: "G7", ok: false, detail: "the page has no heading (" + sel + ")" + (expected == null ? "" : "; wanted '" + String(expected).trim() + "'") };
  if (found.length > 1) return { id: "G7", ok: false, detail: "the page has " + found.length + " headings (" + sel + "): " + list + "; a screen has one" };
  if (expected == null) return { id: "G7", ok: true, detail: "" };
  const want = String(expected).replace(/\s+/g, " ").trim();
  return { id: "G7", ok: found[0] === want, detail: found[0] === want ? "" : "the page's heading is " + list + ", wanted '" + want + "'" };
}
export async function shows(page, texts) {
  const visible = await page.eval(VISIBLE_TEXT);
  const missing = (texts ?? []).filter((t) => !visible.some((v) => v.includes(t)));
  return { id: "SHOWS", ok: missing.length === 0, detail: missing.length ? "not on the screen: " + missing.join(", ") : "", items: missing };
}
export async function g8(page, { fired = 0, errorSelector = '[role="alert"]', emptyTexts = [] } = {}) {
  if (!fired) return null;
  const alerts = await page.eval("[...document.querySelectorAll(" + JSON.stringify(errorSelector) + ")].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; }).filter((e) => !document.querySelector('main') || e.closest('main')).map((e) => ({ text: e.innerText.trim().slice(0, 80), retry: !!e.querySelector('button, a, [role=button]') }))");
  const visible = await page.eval(VISIBLE_TEXT);
  const empties = emptyTexts.filter((t) => visible.some((v) => v.includes(t)));
  const bad = [];
  if (!alerts.length) bad.push("a read failed (" + fired + " injected) and nothing on the screen says so (no visible " + errorSelector + ")");
  else if (!alerts.some((a) => a.retry)) bad.push("the error is shown without a way to retry");
  if (empties.length) bad.push("the empty text is shown for a read that failed: " + empties.join(", "));
  return { id: "G8", ok: bad.length === 0, detail: bad.join("; "), items: bad };
}
export async function near(page, groups, limit = 260) {
  const missing = await page.eval("(() => { const groups = " + JSON.stringify(groups ?? []) + "; const limit = " + Number(limit) + "; const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim(); const cards = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none'; }).map((e) => norm(e.innerText)).filter((t) => t && t.length <= limit); return groups.filter((g) => !cards.some((t) => g.every((w) => t.includes(w)))).map((g) => g.join(' + ')); })()");
  return { id: "NEAR", ok: missing.length === 0, detail: missing.length ? "not together in one card of the screen: " + missing.join("; ") : "", items: missing };
}
export async function absent(page, texts) {
  const visible = await page.eval(VISIBLE_TEXT);
  const seen = (texts ?? []).filter((t) => visible.some((v) => v.includes(t)));
  return { id: "HIDES", ok: seen.length === 0, detail: seen.length ? "visible but must not be: " + seen.join(", ") : "", items: seen };
}
function contrastScan(o) {
  var cv = document.createElement("canvas"); cv.width = cv.height = 1; var cx = cv.getContext("2d", { willReadFrequently: true }); var cache = {};
  var rgba = function (s) { if (cache[s]) return cache[s]; cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); var d = cx.getImageData(0, 0, 1, 1).data; return (cache[s] = [d[0], d[1], d[2], d[3] / 255]); };
  var over = function (top, under) { var a = top[3]; return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1]; };
  var lum = function (c) { var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  var ratio = function (a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  var hex = function (c) { return "#" + [0, 1, 2].map(function (i) { return ("0" + Math.round(c[i]).toString(16)).slice(-2); }).join(""); };
  var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, bad = [], seen = {}, measured = 0, unmeasured = 0;
  while ((n = w.nextNode())) {
    var t = n.nodeValue.trim(); if (!t) continue;
    var el = n.parentElement; if (!el || el.closest("script,style,noscript,[disabled],[aria-disabled='true'],[aria-hidden='true']")) continue;
    var r = document.createRange(); r.selectNodeContents(n); var b = r.getBoundingClientRect(); if (b.width < 1 || b.height < 1) continue;
    var cs = getComputedStyle(el); if (cs.visibility === "hidden") continue;
    var op = 1, hidden = false, layers = [], image = false, opaque = false;
    for (var e = el; e; e = e.parentElement) {
      var s = getComputedStyle(e); op *= parseFloat(s.opacity || "1");
      if (s.overflow !== "visible") { var q = e.getBoundingClientRect(); if (q.width <= 1 || q.height <= 1) hidden = true; }
      if (!opaque && !image) { if (s.backgroundImage && s.backgroundImage !== "none") image = true; else { var c = rgba(s.backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 0.999) opaque = true; } } }
    }
    if (hidden || op < 0.02) continue;
    if (image) { unmeasured++; continue; }
    var bg = [255, 255, 255, 1]; for (var i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    var fg = rgba(cs.color); fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
    var px = parseFloat(cs.fontSize), need = (px >= 24 || (px >= 18.66 && parseInt(cs.fontWeight, 10) >= 700)) ? o.large : o.normal, cr = ratio(fg, bg); measured++;
    if (cr + 0.005 < need) { var k = hex(fg) + hex(bg) + need; if (!seen[k]) { seen[k] = 1; bad.push({ text: t.slice(0, 40), ratio: Math.round(cr * 100) / 100, need: need, fg: hex(fg), bg: hex(bg) }); } }
  }
  return { bad: bad, measured: measured, unmeasured: unmeasured };
}
export async function g9(page, { normal = 4.5, large = 3 } = {}) {
  const r = await page.eval("(" + contrastScan.toString() + ")(" + JSON.stringify({ normal, large }) + ")");
  const note = r.unmeasured ? r.unmeasured + " text node(s) over an image or gradient were not measured" : "";
  if (!r.bad.length) return { id: "G9", ok: true, detail: note };
  return { id: "G9", ok: false, detail: r.bad.slice(0, 4).map((b) => "'" + b.text + "' " + b.ratio + ":1, needs " + b.need + " (" + b.fg + " on " + b.bg + ")").join("; ") + (r.bad.length > 4 ? "; and " + (r.bad.length - 4) + " more colour pair(s)" : "") + (note ? "; " + note : "") };
}
function themeScan(cls) {
  var st = document.createElement("style"); st.textContent = "*,*::before,*::after{transition:none!important}"; document.head.appendChild(st);
  var cv = document.createElement("canvas"); cv.width = cv.height = 1; var cx = cv.getContext("2d", { willReadFrequently: true });
  var rgba = function (s) { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); var d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  var over = function (top, under) { var a = top[3]; return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1]; };
  var H = document.documentElement, W = H.clientWidth, Y = window.innerHeight;
  var points = [[4, 4], [W - 4, 4], [4, Y - 4], [W - 4, Y - 4], [W / 2, Y / 2]].map(function (p) { return document.elementFromPoint(p[0], p[1]); });
  var sample = function () {
    var out = points.map(function (el) {
      var chain = []; for (var e = el; e; e = e.parentElement) chain.push(e);
      if (chain.indexOf(document.body) < 0) chain.splice(chain.length - 1, 0, document.body);
      var layers = [];
      for (var i = 0; i < chain.length; i++) { var s = getComputedStyle(chain[i]); if (s.backgroundImage && s.backgroundImage !== "none") return "image:" + s.backgroundImage.slice(0, 80); var c = rgba(s.backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; } }
      var bg = [255, 255, 255, 1]; for (var j = layers.length - 1; j >= 0; j--) bg = over(layers[j], bg);
      return bg.slice(0, 3).map(Math.round).join(",");
    });
    out.push("text:" + getComputedStyle(document.body).color); points.forEach(function (el) { if (el) out.push(getComputedStyle(el).color); });
    return out.join(" | ");
  };
  var has = H.classList.contains(cls), a = sample(); H.classList.toggle(cls); void H.offsetWidth; var b = sample(); H.classList.toggle(cls); void H.offsetWidth; st.remove();
  return { has: has, differs: a !== b };
}
export async function themeApplied(page, { theme, themeClass = "dark" } = {}) {
  const r = await page.eval("(" + themeScan.toString() + ")(" + JSON.stringify(themeClass) + ")");
  const want = theme === "dark";
  if (r.has !== want) return { id: "THEME", ok: false, detail: "asked for the " + theme + " theme, <html> " + (r.has ? "has" : "does not have") + " the class '" + themeClass + "': this row did not test what it says" };
  if (want && !r.differs) return { id: "THEME", ok: false, detail: "asked for the dark theme and the class is set, but taking the class away changes nothing that is painted (backdrop at five points, text colour): the dark colours are not applied on this screen" };
  return { id: "THEME", ok: true, detail: "" };
}
export const ALL = { G1: g1, G2: g2, G3: g3, G4: g4, G5: g5, G6: g6 };
