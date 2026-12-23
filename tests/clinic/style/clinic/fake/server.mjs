import http from 'node:http';
import { appendFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { PASSWORD, Refusal, lower, memberOf, now, refuse, uuid } from './lib.mjs';
import { accountByEmail, auth } from './auth.mjs';
import { push, upgradeFor } from './realtime.mjs';
import { storageAllowed } from './storage-rules.mjs';
import { pictureBytes } from './pictures.mjs';
import { DOCUMENT, agreementReview, approveProposal, decideRegistration } from './signup.mjs';
import { changeManaged } from './staff.mjs';
import { openVisit } from './pets.mjs';
import { findAppointment } from './appointments.mjs';
import { asOwner, settle, tick } from './owner.mjs';

const HIDDEN_VACCINATION_COLUMNS = ['administered_by_clinic_id', 'administered_by_user_id', 'qr_session_id'];
const UNANSWERED_FILE = process.env.CLINIC_FAKE_UNANSWERED;
const CONTEXT_PROBE = '__clinic_context';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS', 'access-control-expose-headers': 'Content-Range,Content-Type,x-review-sha256' };

const WITH_CLIENT = ['authorization', 'apikey', 'content-type', 'x-client-info'];
export const EDGE_HEADERS = {
  'clinic-launch-interest': ['content-type', 'apikey'],
  'clinic-agreement-review': WITH_CLIENT,
  'clinic-one-shot-intake': WITH_CLIENT,
  'clinic-username-signin': WITH_CLIENT,
  'managed-staff-recovery': WITH_CLIENT,
  'send-push-notification': [...WITH_CLIENT, 'x-trigger-secret', 'x-source', 'x-supabase-client-platform', 'x-supabase-client-platform-version', 'x-supabase-client-runtime', 'x-supabase-client-runtime-version'],
};
const SENT_BY_AN_APP = /^(?:authorization|apikey|prefer|x-client-info|x-region|x-retry-count|x-source|x-supabase-.+|x-trigger-secret)$/;
const edgeName = (path) => (path.startsWith('/functions/v1/') ? path.slice('/functions/v1/'.length) : null);
const notAllowed = (name, headers) => Object.keys(headers).filter((header) => SENT_BY_AN_APP.test(header) && !EDGE_HEADERS[name].includes(header));

const visibleVaccinations = (ctx) => ctx.t.pet_vaccinations.filter((row) => row.administered_by_type === 'clinic' && row.administered_by_clinic_id && memberOf(ctx.t, ctx.me.userId, row.administered_by_clinic_id) && openVisit(ctx.t, row.administered_by_clinic_id, row.pet_id));
const vaccinationRefused = () => new Refusal(42501, "refused");
const readsHidden = (select) => !select || select.split(',').some((column) => { const name = column.trim(); return name === '*' || HIDDEN_VACCINATION_COLUMNS.includes(name.split(':').pop()); });

const readBody = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
};
const parse = (buffer) => { try { return buffer.length ? JSON.parse(buffer) : {}; } catch { return {}; } };

export function install({ personas, rpc, personaRpc, profileOf, buckets, edgeFunctions, channels }) {
  const createServer = http.createServer.bind(http);
  let faults = [];
  let refusals = [];
  const fired = [];
  const log = [];
  let calls = [];
  const reported = new Set();
  let captured;

  http.createServer = (original) => {
    const inner = (method, url, body) => new Promise((resolve) => {
      const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      Object.assign(request, { method, url, headers: {} });
      const chunks = [];
      let status = 200;
      original(request, { writeHead: (code) => { status = code; }, end: (chunk) => { if (chunk) chunks.push(Buffer.from(chunk)); resolve({ status, json: parse(Buffer.concat(chunks)) }); } });
    });

    const context = async () => {
      await inner('POST', '/rest/v1/rpc/' + CONTEXT_PROBE, {});
      const { tables: t, user } = captured;
      const persona = personas.find((p) => p.user.id === user.id);
      const ctx = { t, user, persona };
      const profile = profileOf(ctx);
      ctx.me = { userId: user.id, email: user.email, name: profile.full_name, verified: t._accounts.find((a) => a.id === user.id)?.confirmed ?? true, clinicId: profile.clinic_id, role: profile.role, active: profile.membership_status === 'active', exportGrant: Boolean(user.exportGrant), organization: Boolean(user.organization), profile };
      return ctx;
    };

    const signInAs = async (account) => {
      if (account) {
        let persona = personas.find((p) => p.user.id === account.id);
        if (!persona) {
          persona = { id: 'account-' + account.id, label: account.name, role: 'account', user: { id: account.id, aud: 'authenticated', role: 'authenticated', email: account.email, email_confirmed_at: now(), user_metadata: { full_name: account.name }, app_metadata: { provider: 'email' }, identities: [] }, apply(tables) { if (!tables.profiles.some((row) => row.id === account.id)) tables.profiles.push({ id: account.id, email: account.email, full_name: account.name }); } };
          personas.push(persona);
        }
        await inner('POST', '/__dev/switch', { id: persona.id });
      }
      return (await inner('GET', '/__dev/session')).json;
    };

    const send = (response, status, body, headers = {}) => {
      const raw = Buffer.isBuffer(body) || typeof body === 'string';
      response.writeHead(status, { ...CORS, 'content-type': raw ? 'text/plain' : 'application/json', ...headers });
      response.end(body === undefined ? undefined : raw ? body : JSON.stringify(body));
    };
    const answer = (response, result) => {
      if (result.location) return send(response, result.status, undefined, { location: result.location });
      if (result.pdf) return send(response, result.status, result.pdf, { 'content-type': 'application/pdf', ...result.headers });
      if (result.html) return send(response, result.status, result.html, { 'content-type': 'text/html; charset=utf-8' });
      return send(response, result.status, result.json);
    };

    const unknown = (name) => {
      if (UNANSWERED_FILE && !reported.has(name)) { reported.add(name); appendFileSync(UNANSWERED_FILE, name + '\n'); }
      return new Refusal('PGRST202', "refused");
    };
    const callRpc = async (name, args) => {
      calls.push({ name, args });
      const ctx = await context();
      if (name === 'get_my_profile') {
        const { clinic_id: clinicId, membership_status: status } = ctx.me.profile;
        return clinicId || status || ctx.t._removed[ctx.me.userId] ? ctx.me.profile : { success: false, error: "not_found" };
      }
      const special = personaRpc(ctx.persona, name);
      if (special) return special(args, ctx.t, ctx.user);
      if (Object.hasOwn(rpc.written, name)) return rpc.written[name](args, ctx);
      if (Object.hasOwn(rpc.original, name)) return rpc.original[name](args, ctx.t, ctx.user);
      throw unknown(name);
    };

    const storage = async (request, url, body, ctx) => {
      const parts = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length)).split('/');
      const mode = ['public', 'sign', 'authenticated', 'info', 'list'].includes(parts[0]) ? parts.shift() : 'object';
      const bucket = parts.shift();
      const name = parts.join('/');
      const notFound = { status: 400, json: { statusCode: '404', error: 'not_found', message: "not_found" } };
      if (!buckets.includes(bucket)) return { status: 400, json: { statusCode: '404', error: "not_found", message: "not_found" } };
      if (!storageAllowed(ctx, { method: request.method, mode, bucket, name, token: url.searchParams.get('token'), authorization: request.headers.authorization })) return { status: 400, json: { statusCode: '403', error: 'Unauthorized', message: "refused" } };
      const found = ctx.t._objects.find((o) => o.bucket === bucket && o.name === name);
      if (mode === 'sign' && request.method === 'POST') return found ? { status: 200, json: { signedURL: `/object/sign/${bucket}/${name}?token=fake` } } : notFound;
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (!found) return notFound;
        if (found.picture) return { status: 200, pdf: pictureBytes(found.picture), headers: { 'content-type': found.mime, 'cache-control': 'private, no-store' } };
        if (found.mime === 'application/pdf') return { status: 200, pdf: DOCUMENT, headers: { 'content-type': found.mime } };
        if (/^image\/(png|jpeg|webp)$/.test(found.mime)) return { status: 200, pdf: PIXEL, headers: { 'content-type': 'image/png' } };
        return { status: 200, pdf: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#d9ece9"/></svg>'), headers: { 'content-type': 'image/svg+xml' } };
      }
      if (request.method === 'DELETE') {
        const names = name ? [name] : parse(body).prefixes ?? [];
        ctx.t._objects = ctx.t._objects.filter((o) => !(o.bucket === bucket && names.includes(o.name)));
        return { status: 200, json: names.map((n) => ({ name: n })) };
      }
      if (!ctx.me.userId) return { status: 400, json: { statusCode: '403', error: 'Unauthorized', message: "refused" } };
      if (found && request.headers['x-upsert'] !== 'true') return { status: 400, json: { statusCode: '409', error: 'Duplicate', message: "refused" } };
      const type = request.headers['content-type'] ?? '';
      const mime = type.startsWith('multipart/') ? (body.toString('latin1').match(/content-type:\s*([\w/+.-]+)/i)?.[1] ?? 'application/octet-stream') : type.split(';')[0];
      if (!found) ctx.t._objects.push({ bucket, name, mime, size: body.length, owner: ctx.me.userId });
      return { status: 200, json: { Key: `${bucket}/${name}`, Id: uuid() } };
    };

    const edge = {
      'clinic-agreement-review': (body, ctx) => agreementReview(body, ctx),
      'clinic-launch-interest': (body, ctx) => {
        if (!Object.keys(body).length) return { status: 400, json: { error: 'invalid_request' } };
        ctx.t._interest.push(body);
        return { status: 200, json: { saved: true } };
      },
      'clinic-username-signin': async (body, ctx) => {
        const username = lower(body.username);
        const person = ctx.t._members.find((m) => ctx.t._usernames[m.user_id] === username && m.status === 'active');
        const account = person && accountByEmail(ctx.t, personas, person.email);
        if (!account || body.password !== (ctx.t._passwords[account.id] ?? PASSWORD)) return { status: 401, json: { error: 'invalid_credentials' } };
        return { status: 200, json: await signInAs(account) };
      },
      'managed-staff-recovery': (body, ctx) => {
        changeManaged({ p_staff_id: body.staffId, p_action: 'recover' }, ctx);
        return { status: 200, json: { ok: true } };
      },
      'send-push-notification': (_body, ctx) => ({ status: 200, json: { success: true, sent: ctx.t.push_tokens.filter((row) => row.user_id === ctx.me.userId).length } }),
    };
    const unwritten = edgeFunctions.filter((name) => !Object.hasOwn(edge, name));
    if (unwritten.length) throw new Error('clinic fake: listed without an answer: ' + unwritten.join(', '));
    const unlisted = edgeFunctions.filter((name) => !Object.hasOwn(EDGE_HEADERS, name));
    if (unlisted.length) throw new Error('clinic fake: listed without its live headers: ' + unlisted.join(', '));

    const hq = (ctx, body) => {
      if (body.action === 'owner-proposes') {
        const row = findAppointment(ctx.t, body.appointment_id) ?? refuse('55000', "refused");
        Object.assign(row, { status: 'counter_proposed', pre_proposal_status: row.status, proposed_date: body.date, proposed_time: body.time, user_id: row.patient_id, proposed_by: row.patient_id });
        return { ok: true };
      }
      if (body.action === 'approve-proposal') return approveProposal(ctx.t, body.token);
      if (body.action === 'approve-registration' || body.action === 'reject-registration') return decideRegistration(ctx.t, body.request_id, body.action === 'approve-registration');
      if (body.action === 'expire-signing-link') {
        const packet = ctx.t._packets.find((p) => p.draft_id === body.draft_id) ?? refuse('55000', "refused");
        packet.link.expires_at = now();
        return { ok: true };
      }
      if (body.action === 'expire-codes') {
        for (const row of [...ctx.t._links, ...Object.values(ctx.t._otps)]) row.expires_at = now();
        return { ok: true };
      }
      return refuse('22023', "refused");
    };

    const tableRules = (ctx, request, url, body) => {
      const table = url.pathname.slice('/rest/v1/'.length);
      if (table !== 'pet_vaccinations') return null;
      const select = url.searchParams.get('select');
      const returns = /return=representation/.test(request.headers.prefer ?? '');
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (readsHidden(select)) throw vaccinationRefused();
        return { rows: visibleVaccinations(ctx) };
      }
      if (request.method === 'PATCH') return returns ? { status: 200, json: [] } : { status: 204 };
      if (returns && readsHidden(select)) throw vaccinationRefused();
      if (request.method === 'POST') {
        const row = [parse(body)].flat()[0];
        const staffThere = row.administered_by_type === 'clinic' && memberOf(ctx.t, ctx.me.userId, row.administered_by_clinic_id);
        if (!staffThere || !row.qr_session_id || (row.administered_by_user_id ?? ctx.me.userId) !== ctx.me.userId || !openVisit(ctx.t, row.administered_by_clinic_id, row.pet_id)) throw new Refusal(42501, "refused");
      }
      return null;
    };

    const faultFor = (url) => {
      const fault = faults.find((f) => url.includes(f.match) && f.times > 0);
      if (!fault) return null;
      fault.times--;
      fired.push({ at: now(), url: url.slice(0, 200), fault: fault.match });
      return fault;
    };
    const emptied = (result) => {
      if (Array.isArray(result)) return [];
      if (result && typeof result === 'object' && Array.isArray(result.data)) return { ...result, data: [] };
      return null;
    };

    const handle = async (request, response) => {
      const url = new URL(request.url, 'http://fake');
      const path = url.pathname;
      if (!path.startsWith('/__')) log.push(`${request.method} ${path}${url.search}`.slice(0, 200));
      const edgeAsked = edgeName(path);
      if (request.method === 'OPTIONS') return send(response, 204, undefined, Object.hasOwn(EDGE_HEADERS, edgeAsked ?? '') ? { 'access-control-allow-headers': EDGE_HEADERS[edgeAsked].join(', '), 'access-control-allow-methods': 'POST, OPTIONS' } : {});
      if (Object.hasOwn(EDGE_HEADERS, edgeAsked ?? '') && notAllowed(edgeAsked, request.headers).length) return request.socket.destroy();
      if (path === '/__log') return send(response, 200, log);
      const body = await readBody(request);
      if (path === '/__dev/fault') {
        if (request.method === 'DELETE') faults = [];
        if (request.method === 'POST') {
          const fault = parse(body);
          if (!fault.match) return send(response, 400, { message: "refused" });
          faults.push({ times: 1, ...fault });
        }
        return send(response, 200, { armed: faults, fired });
      }
      if (path === '/__dev/reset') { faults = []; refusals = []; calls = []; reported.clear(); }
      if (path === '/__dev/calls') return send(response, 200, calls);
      if (path === '/__dev/push') return send(response, 200, request.method === 'POST' ? { sent: push(parse(body)) } : { socket: 'ws://127.0.0.1:' + request.socket.localPort });
      if (path === '/__dev/refuse') {
        if (request.method === 'DELETE') refusals = [];
        if (request.method === 'POST') {
          const spec = parse(body);
          if (!spec.match || !spec.body) return send(response, 400, { message: "refused" });
          refusals.push({ status: 400, times: 1, ...spec });
        }
        return send(response, 200, { armed: refusals });
      }
      if (path === '/__dev/mail') return send(response, 200, (await context()).t._mail);
      if (path === '/__dev/hq' && request.method === 'POST') return send(response, 200, hq(await context(), parse(body)));

      if (path.startsWith('/__dev/as-owner/') && request.method === 'POST') {
        const result = asOwner((await context()).t, path.slice('/__dev/as-owner/'.length), parse(body));
        return send(response, result.status, result.body);
      }
      if (path === '/__dev/tick' && request.method === 'POST') {
        const { t } = await context();
        settle(t);
        const ended = tick(t);
        settle(t);
        return send(response, 200, { ended });
      }

      const fault = path.startsWith('/__') ? null : faultFor(request.url);
      if (fault) {
        const wait = fault.delayMs ?? (fault.kind === 'slow' ? fault.ms ?? 3000 : 0);
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        if (fault.timeout) return;
        if (fault.kind === 'offline') return request.socket.destroy();
        if (fault.kind === 'fail') return send(response, 500, { code: 'XX000', message: "refused" });
        if (fault.kind === 'refuse') return send(response, 403, { code: '42501', message: "refused" });
        if (fault.status) return send(response, fault.status, { code: 'injected', message: 'injected fault ' + fault.status });
      }
      const scripted = path.startsWith('/__') ? null : refusals.find((spec) => spec.times > 0 && request.url.includes(spec.match));
      if (scripted) {
        scripted.times--;
        return send(response, scripted.status, scripted.body);
      }
      const empty = fault?.kind === 'empty';

      if (path.startsWith('/rest/v1/rpc/')) {
        const result = await callRpc(path.slice('/rest/v1/rpc/'.length), parse(body));
        return send(response, 200, JSON.stringify((empty ? emptied(result) : result) ?? null), { 'content-type': 'application/json' });
      }
      if (path.startsWith('/auth/v1')) {
        const ctx = await context();
        const result = await auth({ method: request.method, path: path.slice('/auth/v1'.length), query: url.searchParams, body: parse(body), t: ctx.t, people: personas, signInAs, current: () => ctx.user });
        if (result) return answer(response, result);
      }
      if (path.startsWith('/functions/v1/')) {
        const name = path.slice('/functions/v1/'.length);
        if (!Object.hasOwn(edge, name)) return send(response, 404, { code: 'NOT_FOUND', message: "not_found" });
        return answer(response, await edge[name](parse(body), await context()));
      }
      if (path.startsWith('/storage/v1/object/')) return answer(response, await storage(request, url, body, await context()));
      const replay = Readable.from(body.length ? [body] : []);
      Object.assign(replay, { method: request.method, url: request.url, headers: request.headers });
      if (path.startsWith('/rest/v1/')) {
        if (empty) return send(response, 200, []);
        const ctx = await context();
        const ruled = tableRules(ctx, request, url, body);
        if (ruled?.rows) {
          const all = ctx.t.pet_vaccinations;
          ctx.t.pet_vaccinations = ruled.rows;
          const answered = original(replay, response);
          ctx.t.pet_vaccinations = all;
          return answered;
        }
        if (ruled) return send(response, ruled.status, ruled.json);
      }
      return original(replay, response);
    };

    const server = createServer((request, response) => {
      handle(request, response).catch((error) => {
        if (error instanceof Refusal) return send(response, error.status, error.body);
        console.error('clinic fake: ' + request.method + ' ' + request.url, error);
        return send(response, 500, { code: 'XX000', message: String(error.stack ?? error) });
      });
    });
    server.on('upgrade', upgradeFor(channels));
    const listenTo = server.on.bind(server);
    server.on = (event, listener) => (event === 'upgrade' ? server : listenTo(event, listener));
    return server;
  };

  return { capture: (tables, user) => { captured = { tables, user }; }, probe: CONTEXT_PROBE };
}
