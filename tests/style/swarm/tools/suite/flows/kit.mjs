import fs from "node:fs";
import path from "node:path";

export class FlowAbort extends Error {}

const VISIBLE = "(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.nodeValue.replace(/\\s+/g, ' ').trim(); if (!t) continue; const e = n.parentElement; if (!e || ['SCRIPT','STYLE','NOSCRIPT','TEMPLATE'].includes(e.tagName)) continue; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue; const r = e.getBoundingClientRect(); if (r.width === 0 && r.height === 0) continue; out.push(t); } return out.join(' | '); })()";

const matcher = (what) => what instanceof RegExp ? { re: what.source, flags: what.flags } : { text: String(what) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadLocale(root, lang) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  const flat = read(path.join(root, "src/locales", lang + ".json"));
  if (flat) return flat;
  const merged = {};
  const features = path.join(root, "src/features");
  if (fs.existsSync(features)) for (const d of fs.readdirSync(features)) Object.assign(merged, read(path.join(features, d, "locales", lang + ".json")) ?? {});
  Object.assign(merged, read(path.join(root, "src/shared/i18n", "common." + lang + ".json")) ?? {});
  if (!Object.keys(merged).length) throw new Error("kit: no locale files for '" + lang + "' under " + root + "/src");
  return merged;
}

export function makeContext({ official, generic, applyMutation, supabaseUrl, root, recordCheck, locale }) {
  const { page, lang, width, origin: site, proxy, ready = null } = official;
  const overlay = proxy, upstream = proxy;
  const post = async (origin, route, method, body) => {
    const r = await fetch(origin + route, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    return r.json().catch(() => ({}));
  };
  const ctx = {
    page, lang, width, site, proxy, overlay, upstream, supabaseUrl,
    sleep,
    signOutDevice: () => official.signOut(),
    generic: (label) => generic(label),
    applyMutation,
    t(key, vars) {
      const raw = locale[key];
      if (raw === undefined) throw new FlowAbort("kit: the app has no locale key '" + key + "' in " + lang);
      return vars ? raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(vars[k] ?? "")) : raw;
    },
    check(id, ok, detail = "") { recordCheck(id, !!ok, ok ? "" : String(detail)); return !!ok; },
    need(id, ok, detail = "") { if (!ctx.check(id, ok, detail)) throw new FlowAbort(id + ": " + detail); },
    async open(p) { await page.goto(site + p); await page.settle(20000, 700, ready); },
    async navigate(to) { await page.eval("(() => { history.pushState({}, '', " + JSON.stringify(to) + "); dispatchEvent(new PopStateEvent('popstate')); })()"); await page.settle(8000, 500, ready); },
    path: () => page.eval("location.pathname + location.search"),
    text: () => page.eval(VISIBLE),
    async hasText(what) { return page.eval("(() => { const m = " + JSON.stringify(matcher(what)) + "; const t = " + VISIBLE + "; return m.re ? new RegExp(m.re, m.flags).test(t) : t.includes(m.text); })()"); },
    async waitText(what, ms = 15000) { try { await page.waitFor("(() => { const m = " + JSON.stringify(matcher(what)) + "; const t = " + VISIBLE + "; return m.re ? new RegExp(m.re, m.flags).test(t) : t.includes(m.text); })()", ms); return true; } catch { return false; } },
    async waitGone(what, ms = 15000) { try { await page.waitFor("(() => { const m = " + JSON.stringify(matcher(what)) + "; const t = " + VISIBLE + "; return !(m.re ? new RegExp(m.re, m.flags).test(t) : t.includes(m.text)); })()", ms); return true; } catch { return false; } },
    async waitPath(what, ms = 15000) { try { await page.waitFor("(() => { const m = " + JSON.stringify(matcher(what)) + "; const p = location.pathname; return m.re ? new RegExp(m.re, m.flags).test(p) : p === m.text; })()", ms); return true; } catch { return false; } },
    async waitFor(js, ms = 15000) { try { await page.waitFor(js, ms); return true; } catch { return false; } },
    async settle(ms = 8000) { await page.settle(ms, 500, ready); },
    async tap(what, opts = {}) {
      await sleep(opts.wait ?? 300);
      let found;
      for (let attempt = 0; attempt < (opts.retries ?? 6); attempt++) {
        found = await page.eval("(() => { const m = " + JSON.stringify(matcher(what)) + "; const opts = " + JSON.stringify(opts) + "; document.querySelectorAll('[data-s2-tap]').forEach((e) => e.removeAttribute('data-s2-tap'));" +
        "const scope = opts.within ? [...document.querySelectorAll(opts.within)].pop() : document; if (!scope) return { error: 'no scope ' + opts.within };" +
        "const sel = opts.any ? '*' : 'button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], [role=option], [role=combobox], label, summary, input[type=submit], input[type=checkbox], input[type=radio]';" +
        "const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim(); const list = [...scope.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false; if (e.matches('select, option') && e.closest('[aria-hidden=true]')) return false; if (e.disabled || e.getAttribute('aria-disabled') === 'true') return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none'; });" +
        "const label = (e) => norm(e.innerText) || norm(e.getAttribute('aria-label')) || norm(e.value);" +
        "const hit = list.filter((e) => { const t = label(e); const a = norm(e.getAttribute('aria-label')); return m.re ? (new RegExp(m.re, m.flags).test(t) || new RegExp(m.re, m.flags).test(a)) : (t === m.text || a === m.text || t.includes(m.text)); });" +
        "if (!hit.length) return { error: 'nothing to tap for ' + (m.re ? '/' + m.re + '/' : JSON.stringify(m.text)), seen: list.map(label).filter(Boolean).slice(0, 25) };" +
        "const exact = hit.filter((e) => !m.re && label(e) === m.text); const pick = (exact.length ? exact : hit)[opts.nth ?? 0]; if (!pick) return { error: 'nth ' + opts.nth + ' of ' + hit.length };" +
        "pick.setAttribute('data-s2-tap', '1'); return { ok: label(pick) }; })()");
        if (!found.error?.startsWith("nothing to tap")) break;
        await sleep(450);
      }
      if (found.error) throw new FlowAbort("tap: " + found.error + (found.seen ? " (visible: " + found.seen.join(" / ") + ")" : ""));
      await page.click("[data-s2-tap]");
      return found.ok;
    },
    async fill(target, value) {
      const sel = await page.eval("(() => { const target = " + JSON.stringify(target) + "; document.querySelectorAll('[data-s2-fill]').forEach((e) => e.removeAttribute('data-s2-fill'));" +
        "const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };" +
        "const all = [...document.querySelectorAll('input, textarea, select')].filter(vis); let hit = null;" +
        "if (typeof target === 'object') hit = all.find((e) => e.matches(target.css));" +
        "else { const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim(); hit = all.find((e) => e.id === target || e.name === target) || all.find((e) => norm(e.placeholder) === target) || all.find((e) => { const l = e.labels && e.labels[0]; return l && norm(l.innerText).replace(/\\s*\\*$/, '') === target; }) || all.find((e) => { const l = e.labels && e.labels[0]; return l && norm(l.innerText).includes(target); }) || all.find((e) => norm(e.getAttribute('aria-label')) === target); }" +
        "if (!hit) return { error: 'no field ' + JSON.stringify(target), seen: all.map((e) => e.id || e.name || e.placeholder || e.type) }; hit.setAttribute('data-s2-fill', '1'); return { ok: true }; })()");
      if (sel.error) throw new FlowAbort("fill: " + sel.error + (sel.seen ? " (fields: " + sel.seen.join(", ") + ")" : ""));
      await page.type("[data-s2-fill]", value);
    },
    async setValue(css, value) {
      const ok = await page.eval("(() => { const e = document.querySelector(" + JSON.stringify(css) + "); if (!e) return false; const proto = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, " + JSON.stringify(value) + "); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      if (!ok) throw new FlowAbort('setValue: nothing matches ' + css);
    },
    async seed(table, rows) {
      const r = await fetch(upstream + "/rest/v1/" + table, { method: "POST", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify(rows), signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new FlowAbort("seed " + table + ": " + r.status);
    },
    async patch(route, body) {
      const r = await fetch(upstream + "/rest/v1/" + route, { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
      const rows = await r.json().catch(() => []);
      if (!r.ok || !rows.length) throw new FlowAbort("patch " + route + ": " + r.status + ", " + rows.length + " row(s)");
    },
    async calls(match, method) {
      const log = await (await fetch(overlay + "/__flow/log", { signal: AbortSignal.timeout(8000) })).json();
      if (!Array.isArray(log)) throw new FlowAbort("kit: the request log did not come back: " + JSON.stringify(log).slice(0, 300));
      return log.filter((c) => c.url.includes(match) && (!method || c.method === method));
    },
    async clearCalls() { await fetch(overlay + "/__flow/log", { method: "DELETE", signal: AbortSignal.timeout(8000) }); },
    answer: (match, a) => post(overlay, "/__flow/answer", "POST", { match, ...a }),
    fault: (spec) => post(proxy, "/__dev/fault", "POST", spec),
    clearFaults: () => post(proxy, "/__dev/fault", "DELETE"),
    switchPersona: (id) => post(upstream, "/__dev/switch", "POST", { id }),
    async uploadImage(css, name = "pet.jpg") {
      const made = await page.eval("(async () => { const input = document.querySelector(" + JSON.stringify(css) + "); if (!input) return { error: 'no input ' + " + JSON.stringify(css) + " };" +
        "const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); g.fillStyle = '#e8a33d'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#2b2b2b'; g.beginPath(); g.arc(320, 240, 140, 0, 7); g.fill();" +
        "const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));" +
        "if (!blob || blob.size < 1000 || blob.type !== 'image/jpeg') return { error: 'this browser made no JPEG from a canvas (' + (blob ? blob.size + ' bytes of ' + (blob.type || 'no type') : 'toBlob gave null') + '), so the test photo could not be made: that is the browser under test, not the screen' };" +
        "const dt = new DataTransfer(); dt.items.add(new File([blob], " + JSON.stringify(name) + ", { type: 'image/jpeg' })); input.files = dt.files;" +
        "if (!input.files || input.files.length !== 1) return { error: 'this browser did not take a file set from a script (input.files has ' + (input.files ? input.files.length : 'no') + ' entries)' };" +
        "input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); return { bytes: blob.size }; })()");
      if (made.error) throw new FlowAbort("uploadImage: " + made.error);
      return made.bytes;
    },
  };
  return ctx;
}
