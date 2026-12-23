import { PASSWORD, emailShape, lower, sendMail, sha256, uuid, hex64, inDays, now } from './lib.mjs';

export const CODE = '123456';
const MIN_PASSWORD = 6;
const authError = (status, code, msg) => ({ status, json: { code: status, error_code: code, msg, message: msg } });
const expiredCode = () => authError(403, 'otp_expired', "refused");

export const accountByEmail = (t, people, email) => t._accounts.find((a) => a.email === lower(email))
  ?? people.map((p) => p.user).filter((u) => lower(u.email) === lower(email)).map((u) => ({ id: u.id, email: lower(u.email), confirmed: true, name: u.user_metadata?.full_name }))[0];

const passwordOf = (t, account) => t._passwords[account.id] ?? PASSWORD;

const newAccount = (t, { email, password, data, confirmed }) => {
  const account = { id: uuid(), email: lower(email), name: data?.full_name ?? lower(email).split('@')[0], metadata: data ?? {}, confirmed };
  t._accounts.push(account);
  if (password) t._passwords[account.id] = password;
  t._people[account.id] = { membership_status: null, clinic_name: null, clinic_id: null };
  return account;
};
const userOf = (account) => ({ id: account.id, aud: 'authenticated', role: 'authenticated', email: account.email, email_confirmed_at: account.confirmed ? now() : null, user_metadata: account.metadata ?? { full_name: account.name }, app_metadata: { provider: 'email' }, identities: [{}], created_at: now() });

const link = (t, account, type, redirectTo) => {
  const token = hex64();
  t._links.push({ token, type, user_id: account.id, redirect_to: redirectTo ?? '', expires_at: inDays(1), used: false });
  sendMail(t, account.email, type, { token, path: `/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(redirectTo ?? '')}`, code: CODE });
};
const withParams = (redirectTo, params) => redirectTo + (redirectTo.includes('?') ? '&' : '?') + new URLSearchParams(params);
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function auth({ method, path, query, body, t, people, signInAs, current }) {
  const done = async (account) => ({ status: 200, json: await signInAs(account) });
  const redirect = query.get('redirect_to') ?? body.options?.emailRedirectTo ?? '';
  if (path === '/settings') return { status: 200, json: { external: { email: true, google: true }, disable_signup: false, mailer_autoconfirm: false } };
  if (path === '/signup') {
    if (!emailShape(body.email)) return authError(400, 'validation_failed', "refused");
    if (String(body.password ?? '').length < MIN_PASSWORD) return authError(422, 'weak_password', "refused");
    if (accountByEmail(t, people, body.email)) return { status: 200, json: { id: uuid(), email: lower(body.email), identities: [] } };
    const account = newAccount(t, { email: body.email, password: body.password, data: body.data, confirmed: false });
    link(t, account, 'signup', redirect);
    return { status: 200, json: userOf(account) };
  }
  if (path === '/token') {
    const grant = query.get('grant_type');
    if (grant === 'password') {
      const account = accountByEmail(t, people, body.email);
      if (!account || body.password !== passwordOf(t, account)) return authError(400, 'invalid_credentials', "refused");
      if (!account.confirmed) return authError(400, 'email_not_confirmed', "refused");
      return done(account);
    }
    if (grant === 'pkce') {
      const code = t._codes[body.auth_code];
      if (!code) return authError(404, 'flow_state_not_found', "refused");
      delete t._codes[body.auth_code];
      return done(code);
    }
    return { status: 200, json: await signInAs(null) };
  }
  if (path === '/verify') {
    if (method === 'GET') {
      const found = t._links.find((l) => l.token === query.get('token'));
      if (!found || found.used || found.expires_at <= now()) return { status: 303, location: withParams(redirect || found?.redirect_to || '/', { error: 'access_denied', error_code: 'otp_expired', error_description: "refused" }) };
      found.used = true;
      const account = t._accounts.find((a) => a.id === found.user_id) ?? accountByEmail(t, people, people.find((p) => p.user.id === found.user_id)?.user.email);
      account.confirmed = true;
      const code = hex64();
      t._codes[code] = account;
      return { status: 303, location: withParams(found.redirect_to, { code }) };
    }
    const account = accountByEmail(t, people, body.email);
    const sent = account && t._otps[account.email];
    if (!sent || sent.expires_at <= now() || body.token !== CODE) return expiredCode();
    delete t._otps[account.email];
    account.confirmed = true;
    return done(account);
  }
  if (path === '/otp') {
    const account = accountByEmail(t, people, body.email) ?? (body.create_user === false ? null : newAccount(t, { email: body.email, confirmed: false }));
    if (!account) return authError(422, 'otp_disabled', "refused");
    t._otps[account.email] = { expires_at: inDays(1 / 24) };
    sendMail(t, account.email, 'otp', { code: CODE });
    return { status: 200, json: {} };
  }
  if (path === '/resend') {
    const account = accountByEmail(t, people, body.email);
    if (account && !account.confirmed) link(t, account, 'signup', redirect);
    return { status: 200, json: {} };
  }
  if (path === '/recover') {
    const account = accountByEmail(t, people, body.email);
    if (account) link(t, account, 'recovery', redirect);
    return { status: 200, json: {} };
  }
  if (path === '/user' && method === 'PUT') {
    const user = current();
    if (body.password !== undefined) {
      if (String(body.password).length < MIN_PASSWORD) return authError(422, 'weak_password', "refused");
      if (body.password === (t._passwords[user.id] ?? PASSWORD)) return authError(422, 'same_password', "refused");
      t._passwords[user.id] = body.password;
    }
    return { status: 200, json: user };
  }
  if (path === '/authorize') {
    const email = query.get('email') ?? 'google.person@example.invalid';
    const account = accountByEmail(t, people, email) ?? newAccount(t, { email, confirmed: true, data: { full_name: 'Gogo Person' } });
    const code = hex64();
    t._codes[code] = account;
    const back = withParams(redirect, { code });
    return { status: 200, html: `<!doctype html><meta charset="utf-8"><title>Fake Google</title><h1>Fake Google sign-in (local)</h1><p>${escape(account.email)}</p><p><a id="continue" href="${escape(back)}">Continue</a></p><p><a id="cancel" href="${escape(withParams(redirect, { error: 'access_denied', error_description: "refused" }))}">Cancel</a></p>` };
  }
  return null;
}
