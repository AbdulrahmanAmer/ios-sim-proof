import fs from "node:fs";
import path from "node:path";
import { makeContext, loadLocale, FlowAbort } from "./kit.mjs";

const argvOpt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const mutations = () => Object.fromEntries((process.env.S2_MUTATE ?? "").split(",").filter(Boolean).map((p) => p.split("=")));

export function wrapFlow(def, { appDir }) {
  return {
    id: def.id, title: def.title, mutations: def.mutations, lane: def.lane, persona: def.persona ?? null, tiers: ["T0", "T1", "flows"], limitSec: def.limitSec ?? 150, expectFail: def.expectFail,
    async run(o) {
      const checks = [];
      const record = (id, ok, detail) => {
        if (checks.some((x) => x.id === id)) throw new FlowAbort("the check id '" + id + "' is used twice in flow " + def.id);
        checks.push({ id, ok, detail }); if (!ok) console.log("       red " + def.id + "." + id + ": " + String(detail).slice(0, 200)); };
      const post = (route, method, body) => fetch(o.proxy + route, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) }).then((r) => r.json().catch(() => ({})));
      const root = path.join(path.resolve(argvOpt("--root") ?? process.env.S2_ROOT ?? "."), appDir);
      const supabaseUrl = o.supabaseUrl ?? o.allow.allowOrigins.find((x) => /\.supabase\.co$/.test(new URL(x).hostname));
      if (!supabaseUrl) throw new Error("wrap: the project's origin is not among the allowed origins");
      const langKey = JSON.parse(fs.readFileSync(argvOpt("--app"), "utf8")).langKey;
      if (o.lang !== "en" && langKey) await o.page.init("try { localStorage.setItem(" + JSON.stringify(langKey) + ", " + JSON.stringify(o.lang) + "); } catch (e) {}");
      const env = { site: o.origin, proxy: o.proxy, overlay: o.proxy };

      await post("/__flow/config", "POST", { publicOrigin: o.proxy, siteOrigin: o.origin, supabaseUrl });
      await post("/__flow/answer", "DELETE");
      await post("/__flow/log", "DELETE");
      await post("/__dev/reset", "POST", {});
      if (o.lang !== "en" && def.persona) {
        const info = await fetch(o.proxy + "/__dev/info", { signal: AbortSignal.timeout(8000) }).then((r) => r.json());
        const uid = info.personas.find((p) => p.id === def.persona)?.uid;
        if (uid) await fetch(o.proxy + "/rest/v1/profiles?id=eq." + uid, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: o.lang }), signal: AbortSignal.timeout(8000) });
      }
      for (const a of typeof def.answers === "function" ? def.answers(env) : def.answers ?? []) await post("/__flow/answer", "POST", a);
      const injected = [...(def.allowFailed ?? [])];
      const name = mutations()[def.id];
      if (name && !def.mutations?.[name]) throw new Error("flow " + def.id + " has no mutation '" + name + "' (it has: " + Object.keys(def.mutations ?? {}).join(", ") + ")");
      const mutation = name ? (typeof def.mutations[name] === "function" ? await def.mutations[name](env) : def.mutations[name]) : null;
      const applyMutation = async () => {
        for (const a of mutation?.answers ?? []) { await post("/__flow/answer", "POST", a); injected.push(a.match); }
        for (const f of mutation?.faults ?? []) { await o.fault(f); injected.push(f.match); }
      };
      if (mutation && !mutation.late) await applyMutation();
      if (name) console.log("       [" + def.id + " MUTATED: " + name + "]");

      const generic = async (label) => {
        const options = { lang: o.lang, width: o.width, allowConsole: [...o.allow.allowConsole, ...(def.allowConsole ?? [])], allowOrigins: o.allow.allowOrigins, injectedFaults: injected };
        for (const fn of Object.values(o.assert)) { const g = await fn(o.page, options); checks.push({ id: label ? g.id + "@" + label : g.id, ok: g.ok, detail: g.detail }); }
      };
      const c = makeContext({
        official: o, supabaseUrl, root, locale: loadLocale(root, o.lang), recordCheck: record, generic, applyMutation: async () => { if (mutation?.late) await applyMutation(); },
      });
      try { await def.run(c); }
      catch (e) { record("ABORT", false, (e instanceof FlowAbort ? "" : (e?.name ?? "Error") + ": ") + String(e?.message ?? e).slice(0, 300)); }
      if (def.generic !== "none") await generic("");
      return checks;
    },
  };
}
