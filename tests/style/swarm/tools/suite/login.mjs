export const storageKey = (supabaseUrl) => "sb-" + new URL(supabaseUrl).hostname.split(".")[0] + "-auth-token";

export async function sessionFor(fakeOrigin, persona) {
  const r = await fetch(fakeOrigin + "/__dev/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: persona }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("login: the fake has no persona '" + persona + "' (" + r.status + ")");
  const j = await r.json();
  if (!j.session?.access_token || !j.session?.user?.id) throw new Error("login: the fake answered without a session for '" + persona + "'");
  return j.session;
}
export async function setProfileLanguage(fakeOrigin, session, language) {
  const r = await fetch(fakeOrigin + "/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation", authorization: "Bearer " + session.access_token }, body: JSON.stringify({ language }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("login: the fake refused the profile language '" + language + "' for " + session.user.id + " (" + r.status + ")");
  const rows = await r.json();
  if (rows.length && rows[0].language !== language) throw new Error("login: the fake kept the profile language '" + rows[0].language + "', wanted '" + language + "'");
  return rows.length > 0;
}
export const seedScript = (supabaseUrl, session) => "try { localStorage.setItem(" + JSON.stringify(storageKey(supabaseUrl)) + ", " + JSON.stringify(JSON.stringify(session)) + "); } catch (e) { console.error('login seed failed: ' + e.message); }";
export const signedOutScript = (supabaseUrl) => "try { localStorage.removeItem(" + JSON.stringify(storageKey(supabaseUrl)) + "); } catch (e) {}";
