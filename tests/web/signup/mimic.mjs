import { createHash, randomUUID } from "node:crypto";
import { signUpRefused } from "../../style/swarm/tools/apps/aleef-user-app.flows/answers.mjs";
import { defaults as suiteAnswers } from "../../style/swarm/tools/apps/ios-cutout.answers.mjs";

const accounts = new Map();
const mail = [];
const revoked = new Set();
const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const refuse = (status, error_code, msg) => ({ status, body: { code: status, error_code, msg } });
const sixDigits = () => String(100000 + Math.floor(Math.random() * 900000));
const put = (url, method, body) => fetch(url, { method, headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
const publicUser = ({ user }) => user;

function issue(account) {
  const now = Math.floor(Date.now() / 1000);
  const access_token = b64({ alg: "none", typ: "JWT" }) + "." + b64({ sub: account.user.id, role: "authenticated", aud: "authenticated", email: account.user.email, exp: now + 3600 * 24, session_id: randomUUID() }) + ".mimic";
  return { access_token, refresh_token: "mimic-" + randomUUID(), token_type: "bearer", expires_in: 86400, expires_at: now + 86400, user: publicUser(account) };
}
function send(account, kind, link) {
  account.code = sixDigits();
  mail.push({ to: account.user.email, kind, code: kind === "signup" ? account.code : undefined, link, at: Date.now() });
}
const holder = (call) => {
  const token = /^Bearer (.+)$/.exec(call.headers.authorization ?? "")?.[1] ?? "";
  return revoked.has(token) ? null : [...accounts.values()].find((a) => a.user.id === call.userId) ?? null;
};

async function newOwner(call, { email, password, data = {} }) {
  const { session } = await (await put(call.upstream + "/__dev/switch", "POST", { id: "nophone" })).json();
  const now = new Date().toISOString();
  const account = { password, confirmed: false, user: { ...session.user, email, email_confirmed_at: null, confirmed_at: null, user_metadata: { ...data }, app_metadata: { provider: "email", providers: ["email"] }, identities: [{ id: randomUUID(), provider: "email", identity_data: { email } }], created_at: now, updated_at: now } };
  const [row] = await (await put(call.upstream + "/rest/v1/profiles?id=eq." + account.user.id, "PATCH", { email, first_name: data.first_name || null, last_name: data.last_name || null, full_name: [data.first_name, data.last_name].filter(Boolean).join(" "), phone: data.phone ?? null, phone_e164: null, language: data.language ?? "en", avatar_url: null })).json();
  if (!row) throw new Error("the mimic has no profile row for the new owner");
  accounts.set(email.toLowerCase(), account);
  return account;
}

const REAUTH_MS = 10 * 60_000;
async function eraseOwner(call) {
  const owner = holder(call);
  if (!owner || call.json?.confirm !== "DELETE") return { status: owner ? 400 : 401, body: { ok: false, error: owner ? "invalid_body" : "unauthenticated" } };
  if (Date.now() - (owner.provedAt ?? 0) > REAUTH_MS) return { status: 403, body: { ok: false, error: "reauth_required" } };
  for (const route of ["pets?owner_id=eq.", "user_notifications?profile_id=eq.", "profiles?id=eq."]) await fetch(call.upstream + "/rest/v1/" + route + owner.user.id, { method: "DELETE", signal: AbortSignal.timeout(8000) });
  accounts.delete(owner.user.email.toLowerCase());
  return { status: 200, body: { ok: true } };
}

export async function mimicAuth(call) {
  if (call.path === "/__mimic/mail") return { status: 200, body: mail };
  if (call.path === "/functions/v1/delete-my-account" && call.method === "POST" && accounts.size) return eraseOwner(call);
  if (!call.path.startsWith("/auth/v1/")) return null;
  const route = call.path.slice("/auth/v1/".length), body = call.json ?? {}, params = new URLSearchParams(call.search);
  const account = accounts.get(String(body.email ?? "").toLowerCase());
  if (route === "signup") {
    if (account?.confirmed) return { status: 200, body: { ...publicUser(account), id: randomUUID(), identities: [] } };
    if (String(body.password ?? "").length < 6) return refuse(422, "weak_password", "Password should be at least 6 characters.");
    const made = account ?? await newOwner(call, body);
    send(made, "signup");
    return { status: 200, body: publicUser(made) };
  }
  if (route === "resend") { if (account && !account.confirmed) send(account, "signup"); return { status: 200, body: {} }; }
  if (route === "verify") {
    if (body.type !== "signup" || !account?.code || account.code !== body.token) return refuse(403, "otp_expired", "Token has expired or is invalid");
    account.code = null; account.confirmed = true;
    account.user.email_confirmed_at = account.user.confirmed_at = new Date().toISOString();
    return { status: 200, body: issue(account) };
  }
  if (route === "recover") {
    if (account) {
      const code = randomUUID(), back = new URL(params.get("redirect_to") ?? body.redirect_to ?? "https://no-address.invalid/");
      back.searchParams.set("code", code);
      account.recovery = { code, challenge: body.code_challenge };
      send(account, "recovery", back.href);
    }
    return { status: 200, body: {} };
  }
  if (route === "token") {
    const grant = params.get("grant_type");
    if (grant === "password") {
      if (!account || account.password !== body.password) return refuse(400, "invalid_credentials", "Invalid login credentials");
      if (!account.confirmed) return refuse(400, "email_not_confirmed", "Email not confirmed");
      account.provedAt = Date.now();
      return { status: 200, body: issue(account) };
    }
    if (grant === "pkce") {
      const owner = [...accounts.values()].find((a) => a.recovery?.code === body.auth_code);
      if (!owner) return refuse(404, "flow_state_not_found", "invalid flow state, no valid flow state found");
      if (createHash("sha256").update(body.code_verifier ?? "").digest("base64url") !== owner.recovery.challenge) return refuse(400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
      owner.recovery = null;
      return { status: 200, body: issue(owner) };
    }
    return null;
  }
  const signedIn = holder(call);
  if (route === "logout") { if (signedIn) revoked.add(call.headers.authorization.slice(7)); return { status: 204, body: "" }; }
  if (route === "user") {
    if (!signedIn) return accounts.size ? refuse(403, "session_not_found", "Session from session_id claim in JWT does not exist") : null;
    if (call.method === "PUT") {
      if (body.password) signedIn.password = body.password;
      Object.assign(signedIn.user.user_metadata, body.data ?? {});
    }
    return { status: 200, body: publicUser(signedIn) };
  }
  return null;
}

export const defaults = [mimicAuth, ...suiteAnswers.filter((answer) => answer !== signUpRefused)];
