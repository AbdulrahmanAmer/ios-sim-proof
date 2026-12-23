// Fake Supabase for the Aleef dev preview. Zero dependencies, in-memory, dummy data only.
// Speaks just enough PostgREST + GoTrue + storage + functions for the apps' supabase-js client.
// Usage: node fake-supabase.mjs <owner|clinic|dashboard> [port=54321]
// Binds 127.0.0.1 only. Never contacts any network.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appName = process.argv[2] || 'owner';
const port = Number(process.argv[3] || 54321);
const seed = (await import(pathToFileURL(resolve(here, 'seeds', `${appName}.mjs`)).href)).default;
let tables = structuredClone(seed.tables);
const log = [];
// Dev toolbar support: personas (users to sign in as), quick actions, reset. See devbar/.
const { personasFor } = await import(pathToFileURL(resolve(here, 'devbar', 'personas.mjs')).href);
const { actions: allActions } = await import(pathToFileURL(resolve(here, 'devbar', 'actions.mjs')).href);
const personas = personasFor(appName, seed);
const actions = allActions[appName] || [];
let persona = personas[0];
let user = persona.user;
const applyPersona = () => persona.apply(tables);
// pin: the board's screenshot job borrows the fake in its default state, then gives the owner's data back (auto-restores after 10 min)
let pinned = null;
const unpin = () => { if (!pinned) return; ({ tables, persona, user } = pinned); pinned = null; };
applyPersona();

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const jwt = () => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, exp: now + 86400 * 365 })}.fake`;
const session = () => ({ access_token: jwt(), refresh_token: 'fake-refresh', token_type: 'bearer', expires_in: 86400 * 365, expires_at: now + 86400 * 365, user });
const counts = () => Object.fromEntries(Object.entries(tables).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]));

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
  'access-control-expose-headers': 'Content-Range,Content-Type',
};
function send(res, code, body, extra = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string';
  res.writeHead(code, { ...cors, 'content-type': isBuf ? 'text/plain' : 'application/json', ...extra });
  res.end(body === undefined ? undefined : isBuf ? body : JSON.stringify(body));
}

const singular = (s) => s.replace(/ies$/, 'y').replace(/ses$/, 's').replace(/s$/, '');
function val(v) { return v === null || v === undefined ? null : v; }
function cmp(a, b) { return a === b ? 0 : a < b ? -1 : 1; }
function matchOp(rowVal, op, arg) {
  const rv = val(rowVal);
  const num = (x) => (typeof rv === 'number' ? Number(x) : x);
  switch (op) {
    case 'eq': return String(rv) === arg;
    case 'neq': return String(rv) !== arg;
    case 'gt': return rv !== null && cmp(rv, num(arg)) > 0;
    case 'gte': return rv !== null && cmp(rv, num(arg)) >= 0;
    case 'lt': return rv !== null && cmp(rv, num(arg)) < 0;
    case 'lte': return rv !== null && cmp(rv, num(arg)) <= 0;
    case 'is': return arg === 'null' ? rv === null : arg === 'true' ? rv === true : arg === 'false' ? rv === false : false;
    case 'in': return arg.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(rv));
    case 'like': case 'ilike': {
      const re = new RegExp('^' + arg.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*|%/g, '.*') + '$', op === 'ilike' ? 'i' : '');
      return rv !== null && re.test(String(rv));
    }
    case 'cs': case 'ov': return Array.isArray(rv) && arg.replace(/^[{(]|[})]$/g, '').split(',').some((x) => rv.map(String).includes(x));
    default: return true;
  }
}
function parseCond(s) { const i = s.indexOf('.'); return [s.slice(0, i), s.slice(i + 1)]; }
function evalOr(row, expr) {
  const parts = []; let depth = 0, cur = '';
  for (const ch of expr.replace(/^\(|\)$/g, '')) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.some((p) => { const [col, rest] = parseCond(p); const [op, ...a] = rest.split('.'); return matchOp(row[col], op, a.join('.')); });
}
function filterRows(rows, params) {
  let out = rows;
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
    if (k === 'or') { out = out.filter((r) => evalOr(r, v)); continue; }
    if (k === 'and') continue;
    let [op, arg] = parseCond(v);
    let neg = false;
    if (op === 'not') { neg = true; [op, arg] = parseCond(arg); }
    out = out.filter((r) => matchOp(r[k], op, arg) !== neg);
  }
  return out;
}
function splitTop(s) {
  const parts = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => p.trim());
}
function project(rows, selectStr, table) {
  if (!selectStr || selectStr === '*') return rows;
  const items = splitTop(selectStr);
  return rows.map((r) => {
    const o = {};
    for (const it of items) {
      if (it === '*') { Object.assign(o, r); continue; }
      const m = it.match(/^(?:(\w+):)?(\w+)(?:![\w]+)*\((.*)\)$/s);
      if (m) {
        const [, alias, rel, inner] = m;
        o[alias || rel] = embed(r, table, rel, inner);
        continue;
      }
      const cm = it.match(/^(?:(\w+):)?(\w+)(?:::\w+)?$/);
      if (cm) o[cm[1] || cm[2]] = val(r[cm[2]]);
    }
    return o;
  });
}
function embed(parent, ptable, rel, inner) {
  const relRows = tables[rel] || [];
  const fkToRel = `${singular(rel)}_id`;
  if (parent[fkToRel] !== undefined) { // to-one
    const hit = relRows.find((x) => x.id === parent[fkToRel]);
    return hit ? project([hit], inner, rel)[0] : null;
  }
  const fkToParent = `${singular(ptable)}_id`;
  const hits = relRows.filter((x) => x[fkToParent] === parent.id);
  return project(hits, inner, rel);
}
function order(rows, ord) {
  if (!ord) return rows;
  const keys = ord.split(',').map((s) => { const [c, ...d] = s.split('.'); return [c, d.includes('desc'), d.includes('nullsfirst')]; });
  return [...rows].sort((a, b) => {
    for (const [c, desc] of keys) {
      const x = val(a[c]), y = val(b[c]);
      if (x === y) continue;
      if (x === null) return 1; if (y === null) return -1;
      return (cmp(x, y)) * (desc ? -1 : 1);
    }
    return 0;
  });
}

function rpc(name, args) {
  const h = persona.rpc?.[name] ?? seed.rpc?.[name];
  if (typeof h === 'function') return h(args, tables, user);
  if (h !== undefined) return h;
  return seed.rpcDefault !== undefined ? seed.rpcDefault : null;
}

function uuid() { return 'aaaaaaaa-' + Math.random().toString(16).slice(2, 6).padEnd(4, '0') + '-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0'); }

async function body(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString();
  try { return s ? JSON.parse(s) : {}; } catch { return {}; }
}

const svgPlaceholder = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#d9ece9"/><text x="200" y="210" font-family="sans-serif" font-size="28" text-anchor="middle" fill="#134e4a">dummy image</text></svg>';

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (pinned && Date.now() - pinned.at > 600000) unpin();
  if (!p.startsWith('/__dev/')) log.push(`${req.method} ${p}${u.search}`.slice(0, 200));
  if (req.method === 'OPTIONS') return send(res, 204);
  try { // one try for every route: a throw in a dev action or persona must answer 500, not kill the fake (unhandled rejection)
  if (p.startsWith('/__dev/')) {
    const sub = p.slice('/__dev/'.length);
    if (sub === 'info') return send(res, 200, { app: appName, gate: tables.__gate, persona: persona.id, personas: personas.map(({ id, label, role, user: pu }) => ({ id, label, role, uid: pu.id })), actions: actions.map(({ id, label }) => ({ id, label })), counts: counts() });
    if (sub === 'session') return send(res, 200, session());
    if (req.method !== 'POST') return send(res, 405, { message: 'POST only' });
    const b = await body(req);
    if (sub === 'switch') {
      const np = personas.find((x) => x.id === b.id);
      if (!np) return send(res, 404, { message: 'no such persona' });
      persona = np; user = np.user; applyPersona();
      return send(res, 200, { persona: np.id, session: session() });
    }
    if (sub === 'pin') {
      if (b.on && !pinned) { pinned = { tables, persona, user, at: Date.now() }; tables = structuredClone(seed.tables); persona = personas[0]; user = persona.user; applyPersona(); }
      else if (b.on) pinned.at = Date.now();
      else unpin();
      return send(res, 200, { ok: true, pinned: !!pinned });
    }
    if (sub === 'reset') { tables = structuredClone(seed.tables); applyPersona(); return send(res, 200, { ok: true, counts: counts() }); }
    if (sub === 'action') {
      const a = actions.find((x) => x.id === b.id);
      if (!a) return send(res, 404, { message: 'no such action' });
      const message = a.run(tables, user);
      return send(res, 200, { ok: true, message, counts: counts() });
    }
    return send(res, 404, { message: 'unknown dev endpoint' });
  }
  if (p === '/__log') return send(res, 200, log);
  if (p === '/__health') return send(res, 200, { ok: true, app: appName });
    if (p.startsWith('/auth/v1')) {
      const sub = p.slice('/auth/v1'.length);
      if (sub === '/token') return send(res, 200, session());
      if (sub === '/user') return send(res, 200, user);
      if (sub === '/logout') return send(res, 204);
      if (sub === '/settings') return send(res, 200, { external: { email: true, google: false }, disable_signup: false, mailer_autoconfirm: false });
      if (sub === '/signup') return send(res, 200, { ...user, identities: [{}] });
      return send(res, 200, {});
    }
    if (p.startsWith('/functions/v1')) { // a seed function may be a value or (searchParams, tables) => value (live: get-paymob-payment-status)
      await body(req); const fn = seed.functions?.[p.split('/').pop()];
      return send(res, 200, typeof fn === 'function' ? fn(u.searchParams, tables) : fn ?? { ok: true });
    }
    if (p.startsWith('/storage/v1')) {
      if (req.method === 'GET' || req.method === 'HEAD') return send(res, 200, svgPlaceholder, { 'content-type': 'image/svg+xml' });
      await body(req); return send(res, 200, { Key: 'dummy', Id: uuid() });
    }
    if (p.startsWith('/rest/v1/rpc/')) {
      const args = await body(req);
      const out = rpc(p.split('/').pop(), args);
      return send(res, 200, out === undefined ? null : out);
    }
    if (p.startsWith('/rest/v1/')) {
      const t = p.slice('/rest/v1/'.length);
      const rows = (tables[t] ||= []);
      const prefer = req.headers.prefer || '';
      const wantRep = /return=representation/.test(prefer);
      const single = /vnd.pgrst.object/.test(req.headers.accept || '');
      const params = [...u.searchParams];
      const reply = (list, code = 200) => {
        if (single) {
          if (list.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${list.length} rows`, hint: null });
          return send(res, code, list[0]);
        }
        return send(res, code, list);
      };
      if (req.method === 'GET' || req.method === 'HEAD') {
        let out = filterRows(rows, params);
        const total = out.length;
        out = order(out, u.searchParams.get('order'));
        const off = Number(u.searchParams.get('offset') || 0);
        const lim = u.searchParams.get('limit');
        out = out.slice(off, lim ? off + Number(lim) : undefined);
        const range = req.headers.range;
        if (range && /^\d+-\d+$/.test(range)) { const [a, b] = range.split('-').map(Number); out = filterRows(rows, params); out = order(out, u.searchParams.get('order')).slice(a, b + 1); }
        out = project(out, u.searchParams.get('select'), t);
        const hdr = /count=/.test(prefer) ? { 'content-range': `0-${Math.max(total - 1, 0)}/${total}` } : {};
        if (req.method === 'HEAD') return send(res, 200, undefined, hdr);
        if (single) return reply(out);
        return send(res, 200, out, hdr);
      }
      if (req.method === 'POST') {
        const b = await body(req);
        const items = (Array.isArray(b) ? b : [b]).map((x) => ({ id: uuid(), created_at: new Date().toISOString(), ...x }));
        for (const it of items) {
          const dup = /merge-duplicates/.test(prefer) && it.id && rows.findIndex((r) => r.id === it.id);
          if (dup >= 0 && dup !== false) Object.assign(rows[dup], it); else rows.push(it);
        }
        if (!wantRep) return send(res, 201, undefined);
        return reply(project(items, u.searchParams.get('select'), t), 201);
      }
      if (req.method === 'PATCH') {
        const b = await body(req);
        const hit = filterRows(rows, params);
        for (const r of hit) Object.assign(r, b, { updated_at: new Date().toISOString() });
        if (!wantRep) return send(res, 204);
        return reply(project(hit, u.searchParams.get('select'), t));
      }
      if (req.method === 'DELETE') {
        const hit = new Set(filterRows(rows, params));
        tables[t] = rows.filter((r) => !hit.has(r));
        return send(res, wantRep ? 200 : 204, wantRep ? [...hit] : undefined);
      }
    }
    return send(res, 404, { message: 'fake-supabase: no route', path: p });
  } catch (e) {
    return send(res, 500, { message: String(e?.stack || e) });
  }
});
server.on('upgrade', (req, sock) => sock.destroy()); // no realtime
server.listen(port, '127.0.0.1', () => console.log(`fake-supabase[${appName}] listening on http://127.0.0.1:${port}`));
