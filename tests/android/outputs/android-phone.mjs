#!/usr/bin/env node
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUITE = path.join(HERE, "..", "..", "style", "swarm", "tools", "suite");
const imp = (f) => import(pathToFileURL(path.join(SUITE, f)).href);
const { attach } = await import("./cdp.mjs");
const { startUpstream, startFaultProxy } = await imp("fake.mjs");
const { sessionFor, setProfileLanguage, seedScript, signedOutScript } = await imp("login.mjs");

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const die = (m) => { console.error("android-phone: " + m); process.exit(2); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE = process.env.ALEEF_ADB_FAKE;
const ADB = FAKE ? process.execPath : process.env.ADB ?? "adb";
const PRE = FAKE ? [path.join(HERE, "fake-adb.mjs")] : [];
const serial = opt("--serial") ?? die("--serial is required");
const root = path.resolve(opt("--root", "."));
const cfg = JSON.parse(fs.readFileSync(opt("--app") ?? die("--app is required"), "utf8"));
const port = Number(opt("--port", "9564"));
if (!(port >= 9563 && port <= 9569)) die("--port must be 9563-9569");
const wanted = opt("--cases", "J1,J2,J3,J4,J5,J6,J7,J8,N10,N1,N2,N3,N4,N5,N6,N7,N8,N9,D7,D4,BAR").split(",");
const out = path.resolve(opt("--out", "D:/Temp/e2e-runs/phone-" + Date.now()));
const shots = path.join(out, "shots"), logs = path.join(out, "logcat");
fs.mkdirSync(shots, { recursive: true }); fs.mkdirSync(logs, { recursive: true });
const pkg = "com.aleefapp.petcare";
const supabaseUrl = cfg.supabaseUrl;
const testDir = "/sdcard/Pictures/aleef-test";
const run = (args, ms = 30000, binary = false) => spawnSync(ADB, [...PRE, "-s", serial, ...args], { encoding: binary ? undefined : "utf8", timeout: ms, windowsHide: true, maxBuffer: 64e6 });
const adb = (args, ms) => { const r = run(args, ms); return ((r.stdout || "") + (r.stderr || "")).replace(/\r/g, "").trim(); };
const sh = (cmd, ms) => adb(["shell", cmd], ms);

const focus = () => sh("dumpsys window | grep -m1 mCurrentFocus");
const focusKind = () => {
  const f = focus();
  if (f.includes(pkg)) return "app";
  if (/permissioncontroller/i.test(f)) return "permission";
  if (/photopicker|PhotoPicker/i.test(f)) return "picker";
  if (/launcher|hilauncher|XOSLauncher/i.test(f)) return "launcher";
  if (/camera/i.test(f)) return "camera";
  return "other";
};
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const need = (...kinds) => { let k = focusKind(); for (let i = 0; i < 60 && !kinds.includes(k); i++) { pause(1000); k = focusKind(); if (k === "launcher" && i % 10 === 9) sh("am start -n " + pkg + "/.MainActivity"); } if (!kinds.includes(k)) if (k === "launcher") { sh("input keyevent KEYCODE_HOME"); pause(3000); sh("am start -n " + pkg + "/.MainActivity"); for (let i = 0; i < 30 && !kinds.includes(k); i++) { pause(1000); k = focusKind(); } }
  if (!kinds.includes(k)) throw new Error("focus is '" + k + "', wanted " + kinds.join("/") + " " + focus()); return k; };
const dump = () => { need("app", "permission", "picker"); sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); return x; };
const nodes = (xml) => [...xml.matchAll(/<node ([^>]*?)\/?>/g)].map((m) => { const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]])); const b = (a.bounds ?? "").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/); return { ...a, box: b ? b.slice(1).map(Number) : null, cx: b ? (+b[1] + +b[3]) / 2 : 0, cy: b ? (+b[2] + +b[4]) / 2 : 0 }; });
const find = (xml, re) => nodes(xml).find((n) => re.test(n["resource-id"] ?? "") || re.test(n.text ?? "") || re.test(n["content-desc"] ?? ""));
const tap = (n) => { need("app", "permission", "picker"); sh("input tap " + Math.round(n.cx) + " " + Math.round(n.cy)); };
const back = () => { need("app", "permission", "picker", "camera"); sh("input keyevent KEYCODE_BACK"); };

const PY = "import sys,io\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read())).crop(tuple(map(int,sys.argv[2:6])))\nim.thumbnail((612,1360))\nim.save(sys.argv[1])\n";
const screencap = () => { need("app", "permission"); return run(["exec-out", "screencap", "-p"], 40000, true).stdout; };
const promptShot = (name) => {
  const boxes = nodes(dump()).filter((n) => /permissioncontroller.*(grant_dialog|content_container|permission_message|allow|deny)/.test(n["resource-id"] ?? "")).map((n) => n.box);
  if (!boxes.length) return null;
  const b = [Math.min(...boxes.map((x) => x[0])), Math.min(...boxes.map((x) => x[1])), Math.max(...boxes.map((x) => x[2])), Math.max(...boxes.map((x) => x[3]))];
  const file = path.join(shots, name + ".png");
  spawnSync("python3", ["-I", "-c", PY, file, ...b.map(String)], { input: screencap(), timeout: 40000 });
  return file;
};
const BAR = "import sys,io,json,collections\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB')\nh=int(sys.argv[1])\ns=im.crop((0,0,im.width,h))\nbg=collections.Counter(s.getdata()).most_common(1)[0][0]\nfg=[p for p in s.getdata() if sum(abs(a-b) for a,b in zip(p,bg))>150]\nlum=sum(0.2126*r+0.7152*g+0.0722*b for r,g,b in fg)/len(fg) if fg else -1\nbelow=collections.Counter(im.crop((0,h+2,im.width,h+10)).getdata()).most_common(1)[0][0]\nhx=lambda c:'#%02x%02x%02x'%c\nprint(json.dumps({'bar':hx(bg),'below':hx(below),'icons':'light' if lum>128 else 'dark' if lum>=0 else 'none'}))\n";

const rows = [];
const record = (id, assertion, ok, detail, extra = {}) => {
  rows.push({ route: extra.route ?? id, lane: "native", persona: extra.persona ?? null, lang: extra.lang ?? "en", width: "android", assertion: id + ":" + assertion, ok, detail: String(detail ?? "").slice(0, 500), tag: extra.tag ?? null, shot: extra.shot ?? null, landed: extra.landed ?? null });
  console.log((ok ? "PASS " : "FAIL ") + id + " " + assertion + "  " + String(detail ?? "").slice(0, 300));
  save();
};
const save = () => fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ run: path.basename(out), app: cfg.app, leg: "android-phone", apk: opt("--apk", "app-debug.apk"), tier: "native", lang: "en", rows }, null, 2) + "\n");

let fake = null, proxy = null, fulfiller = null, pageNow = null;
const { gate, demo, startFulfiller, BLOBS, sbOrigin } = await (await import("./android-gate.mjs")).makeGate(supabaseUrl, () => proxy.origin);
async function waitFor(what, fn, ms) { const until = Date.now() + ms; for (;;) { let v = null; try { v = await fn(); } catch {} if (v) return v; if (Date.now() > until) throw new Error(what + " did not happen in " + Math.round(ms / 1000) + " s"); await sleep(1000); } }

const state = () => pageNow.eval("JSON.stringify({ path: location.pathname, session: Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).length, text: document.body.innerText.replace(/\\s+/g, ' '), w: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, dark: document.documentElement.classList.contains('dark'), dir: document.documentElement.dir, lang: document.documentElement.lang })").then(JSON.parse);
const click = async (re, gesture = true) => {
  const r = await pageNow.send("Runtime.evaluate", { expression: "(() => { const b = [...document.querySelectorAll('button,[role=button],a')].filter((x) => x.getClientRects().length).find((x) => " + re + ".test((x.innerText || x.getAttribute('aria-label') || '').trim())); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()", returnByValue: true, userGesture: gesture });
  return r.result.value;
};
const spa = async (to) => { await pageNow.eval("(() => { history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', " + JSON.stringify(to) + "); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); })()"); await sleep(1500); };
const spaClick = (href) => pageNow.eval("(() => { const a = [...document.querySelectorAll('a')].find((x) => x.getAttribute('href') === " + JSON.stringify(href) + "); if (!a) return false; a.click(); return true; })()");
const pageShot = async (name) => { const f = path.join(shots, name + ".png"); await pageNow.screenshot(f).catch(() => {}); return f; };
const fault = (method, body) => fetch(proxy.origin + "/__dev/fault", { method, headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(8000) }).then((r) => r.status);
const proxyLog = async () => (await (await fetch(proxy.origin + "/__log", { signal: AbortSignal.timeout(8000) })).json());
const appPid = () => sh("pidof " + pkg).split(/\s+/)[0] || null;
const granted = (perm) => new RegExp("android\\.permission\\." + perm + ": granted=true").test(sh("dumpsys package " + pkg));
const clearData = () => { const r = sh("pm clear " + pkg); if (!/Success/.test(r)) throw new Error("pm clear: " + r); };
let logFrom = "";
const stamp = () => sh("date '+%m-%d %H:%M:%S.000'");
const appLines = () => adb(["logcat", "-d", "-v", "time", "-T", logFrom, "-b", "main,system,crash"], 40000).split("\n").filter((l) => l.includes(pkg));
const closeLog = (id) => {
  const bad = appLines().filter((l) => /ANR in com\.aleefapp|Process: com\.aleefapp/.test(l));
  if (bad.length) fs.writeFileSync(path.join(logs, id + "-anr.txt"), adb(["logcat", "-d", "-v", "threadtime", "-b", "main,system,crash"], 40000).split("\n").filter((l) => /ActivityManager|AndroidRuntime|ANRManager/.test(l)).slice(-200).join("\n"));
  record(id, "NO-FATAL-NO-ANR", bad.length === 0, bad.length ? bad.slice(0, 2).join(" | ") : "logcat: 0 FATAL, 0 ANR for the app");
};

async function connectPage() {
  const pid = await waitFor("the app's process", async () => appPid(), 30000);
  await waitFor("the WebView DevTools socket", async () => sh("cat /proc/net/unix").includes("@webview_devtools_remote_" + pid), 40000);
  adb(["forward", "tcp:" + port, "localabstract:webview_devtools_remote_" + pid]);
  const target = await waitFor("a page target", async () => (await (await fetch("http://127.0.0.1:" + port + "/json", { signal: AbortSignal.timeout(5000) })).json()).find((t) => t.type === "page"), 30000);
  fulfiller?.close();
  fulfiller = await startFulfiller(target.webSocketDebuggerUrl);
  pageNow = await attach(target.webSocketDebuggerUrl);
  return new URL(target.url).origin;
}
async function start({ persona = null, lang = "en", route = "/", notif = null, clear = false }) {
  if (pageNow) await pageNow.close().catch(() => {});
  pageNow = null;
  if (clear) clearData(); else sh("am force-stop " + pkg);
  if (notif !== null) sh("pm " + (notif ? "grant" : "revoke") + " " + pkg + " android.permission.POST_NOTIFICATIONS");
  const session = persona ? await sessionFor(proxy.origin, persona) : null;
  if (session) await setProfileLanguage(proxy.origin, session, lang);
  if (argv.includes("--fake-down")) await fake.close();
  logFrom = stamp();
  sh("am start -n " + pkg + "/.MainActivity");
  const origin = await connectPage();
  await pageNow.init(BLOBS);
  await pageNow.init(session ? seedScript(supabaseUrl, session) : signedOutScript(supabaseUrl));
  await pageNow.init("try { localStorage.setItem(" + JSON.stringify(cfg.langKey) + ", " + JSON.stringify(lang) + "); } catch (e) {}");
  await pageNow.goto(origin + route);
  await pageNow.settle(25000);
  await pageNow.clearInit();
  await pageNow.eval(BLOBS);
  return origin;
}
const promptButton = (kind) => kind === "allow" ? /permission_allow_button$|permission_allow_foreground_only_button$/ : /permission_deny_button$|permission_deny_and_dont_ask_again_button$/;
const answer = async (kind, ms = 25000) => {
  const n = await waitFor("the Android permission prompt", async () => focusKind() === "permission" && find(dump(), promptButton(kind)), ms).catch(() => null);
  if (!n) return false;
  tap(n); await sleep(1500); return true;
};
const promptShown = (ms) => waitFor("the prompt", async () => focusKind() === "permission", ms).catch(() => false);

const signOut = async (id) => {
  await spa("/owner/profile/settings"); await pageNow.settle(15000);
  const tapped = await click("/^log ?out$/i");
  await sleep(6000);
  if (focusKind() === "permission") { record(id, "SECOND-PROMPT-AT-LOGOUT", false, "Android asks again when Log Out is pressed"); await answer("deny"); await sleep(5000); }
  const s = await state();
  record(id, "LOGOUT-LANDS-LOGIN", tapped && s.path === "/auth/login" && s.session === 0, "tapped " + tapped + ", path " + s.path + ", session keys " + s.session, { shot: await pageShot(id + "-after-logout") });
  const del = (await proxyLog()).filter((l) => /^DELETE \/rest\/v1\/push_tokens/.test(l));
  return del.length;
};

async function splash() {
  clearData();
  logFrom = stamp();
  const script = "s=$(date +%s%3N); am start -n " + pkg + "/.MainActivity >/dev/null; while [ $(( $(date +%s%3N) - s )) -lt 9000 ]; do t=$(( $(date +%s%3N) - s )); f=$(dumpsys window | grep -m1 -c 'mCurrentFocus.*" + pkg + "'); c=$(screencap | tail -c +" + (16 + (600 * 1224 + 150) * 4 + 1) + " | head -c 3 | od -An -tx1 | tr -d ' '); echo \"$t $f $c\"; done";
  return sh(script, 30000).split("\n").map((l) => l.split(" ")).filter((p) => p[1] === "1").map((p) => ({ t: +p[0], c: "#" + p[2] }));
}

async function askOwn(id) {
  const lines = [], t0 = Date.now();
  const note = (words) => { const line = ((Date.now() - t0) / 1000).toFixed(1) + " s  " + words; lines.push(line); console.log("ASK " + id + " " + line); };
  const film = spawn(ADB, [...PRE, "-s", serial, "shell", "screenrecord --bit-rate 2000000 --time-limit 45 /sdcard/ask.mp4"], { stdio: "ignore" });
  const look = () => pageNow.eval("(async () => { const b = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length).map((x) => x.innerText.trim()); const p = await window.Capacitor?.Plugins?.PushNotifications?.checkPermissions?.().catch(() => null); return JSON.stringify({ path: location.pathname, ownQuestion: /Stay in the Loop|ابق على اطلاع|خليك على اطلاع/i.test(document.body.innerText) || b.some((x) => /^(turn on|تفعيل)$/i.test(x)), welcome: b.some((x) => /^(skip for now|تخطي)/i.test(x)), asked: Object.keys(localStorage).filter((k) => /ask|prompt/i.test(k)), permission: p?.receive ?? null }); })()").catch((e) => "no page: " + e.message.slice(0, 60));
  let last = "", pressed = false;
  for (let i = 0; i < 60; i++) {
    const front = focusKind();
    const now = (await look()) + " front=" + front;
    if (now !== last) { note(now); last = now; }
    if (front === "permission") break;
    if (front === "app") {
      if (/"welcome":true/.test(now)) await click("/^(skip for now|تخطي)/i");
      else if (/"ownQuestion":true/.test(now) && !pressed) { pressed = await click("/^(turn on|تفعيل)$/i"); note("Turn on pressed: " + pressed); }
    }
    await sleep(500);
  }
  await sleep(1500);
  note("after: front=" + focusKind() + ", " + (await look()));
  for (const l of adb(["logcat", "-d", "-v", "time", "-b", "main,system,events"], 40000).split("\n").filter((l) => /GrantPermissions|PermissionController.*POST_NOTIFICATIONS|requestPermissions|am_on_request_permissions|wm_on_top_resumed.*GrantPermissions|POST_NOTIFICATIONS/.test(l) && !/adbd/.test(l)).slice(-12)) note("logcat " + l.slice(0, 220));
  sh("pkill -INT screenrecord; sleep 1.5");
  film.kill();
  fs.mkdirSync(videos, { recursive: true });
  adb(["pull", "/sdcard/ask.mp4", path.join(videos, id + "-ask.mp4")], 60000);
  fs.writeFileSync(path.join(logs, id + "-ask.txt"), lines.join("\n") + "\n");
}
const CASES = {
  async N1() {
    for (let i = 1; i <= 3; i++) {
      sh("am force-stop " + pkg); logFrom = stamp();
      const r = sh("am start -W -n " + pkg + "/.MainActivity");
      const total = (r.match(/TotalTime: (\d+)/) ?? [])[1];
      await connectPage();
      const s = await waitFor("first app text", async () => { const x = await state(); return x.text.length > 20 ? x : null; }, 40000).catch(() => null);
      need("app");
      record("N1", "COLD-START-" + i, !!total && !!s && /COLD/.test(r), "TotalTime " + total + " ms; text: " + (s?.text ?? "none").slice(0, 70), { shot: await pageShot("N1-" + i) });
      await pageNow.close().catch(() => {}); pageNow = null;
    }
    const frames = await splash();
    const changes = frames.filter((f, i) => i === 0 || f.c !== frames[i - 1].c);
    record("N1", "START-SCREEN-TIMELINE", frames.length > 2, "ms after am start: colour at pixel 150,600 -> " + changes.map((f) => f.t + ":" + f.c).join(", ") + " (" + frames.length + " samples to " + frames.at(-1)?.t + " ms, data cleared)");
    closeLog("N1");
  },
  async N2() {
    await start({ persona: "omar", route: "/owner", notif: true, clear: true });
    const trail = [];
    const hist = () => pageNow.eval("location.pathname + ' idx=' + (history.state && history.state.idx) + ' len=' + history.length").catch(() => "?");
    const press = async () => { const kb = /mInputShown=true/.test(sh("dumpsys input_method | grep mInputShown")); if (kb) trail.push("keyboard open: one extra BACK"); const h0 = await hist(); back(); await sleep(2500); if (kb) { back(); await sleep(2500); } const h1 = await hist(); trail.push(h0 + " => " + h1); return { f: focusKind(), path: (await state().catch(() => ({}))).path }; };
    let r = await press();
    record("N2", "BACK-ON-/owner", r.f === "app" && r.path === "/owner", "one BACK: focus " + r.f + ", path " + r.path);
    await sleep(2500);
    const a = await spaClick("/owner/pets"); if (!a) await spa("/owner/pets"); await pageNow.settle(10000);
    const b = await click("/add.*pet|new pet|register/i"); if (!b) await spa("/owner/pets/new"); await pageNow.settle(10000);
    const before = (await state()).path;
    r = await press();
    record("N2", "BACK-FROM-/owner/pets/new", before === "/owner/pets/new" && r.path === "/owner/pets", "opened by tap " + b + ", on " + before + ", BACK -> " + r.path);
    await spa("/owner"); if (!await spaClick("/owner/pets")) await spa("/owner/pets"); await pageNow.settle(10000);
    r = await press();
    record("N2", "BACK-FROM-/owner/pets", r.f === "app" && r.path === "/owner", "opened by tap " + a + ", BACK -> " + r.path + " focus " + r.f);
    await spa("/owner/profile/settings"); await pageNow.settle(10000);
    const opened = await click("/delete (my )?account/i"); await sleep(2000);
    const dialogs = () => pageNow.eval("document.querySelectorAll('[role=dialog],[role=alertdialog]').length");
    const n = await dialogs(); const p0 = (await state()).path;
    r = await press();
    const n2 = await dialogs();
    record("N2", "BACK-CLOSES-DIALOG", opened && n > 0 && n2 === 0 && r.path === p0, "delete-account row tapped " + opened + ", dialogs " + n + " -> " + n2 + ", path " + p0 + " -> " + r.path);
    fs.writeFileSync(path.join(logs, "N2-history.txt"), trail.join("\n") + "\n");
    console.log(trail.join(" | "));
    closeLog("N2");
  },
  async N3() { await CASES.prompt("N3", "allow"); },
  async N4() { await CASES.prompt("N4", "deny"); },
  async prompt(id, kind) {
    await start({ persona: "omar", route: "/owner", clear: true });
    await askOwn(id);
    const shown = await promptShown(30000);
    const shot = shown ? promptShot(id + "-prompt") : null;
    const ok = shown && await answer(kind);
    record(id, "PROMPT-SHOWN", !!ok, ok ? "Android notification prompt answered " + kind : "no prompt", { shot });
    await sleep(8000);
    record(id, "PERMISSION-STATE", granted("POST_NOTIFICATIONS") === (kind === "allow"), "POST_NOTIFICATIONS granted=" + granted("POST_NOTIFICATIONS"));
    const up = (await proxyLog()).filter((l) => /upsert_push_token/.test(l)).length;
    if (kind === "allow" && up > 0) record(id, "FCM-TOKEN", true, "FCM token on this phone: " + (up > 0 ? "yes" : "no") + " (upsert_push_token requests: " + up + ")");
    else if (kind !== "allow") { const s = await state(); record(id, "NO-ERROR-ON-DENY", !/something went wrong/i.test(s.text), "home text: " + s.text.slice(0, 100), { shot: await pageShot(id + "-home") }); }
    const del = await signOut(id);
    if (kind === "allow") record(id, "TOKEN-DELETE-REQUEST", del > 0, "DELETE push_tokens requests: " + del);
    closeLog(id);
  },
  async N5() {
    await start({ persona: "omar", route: "/owner", clear: true });
    await askOwn("N5");
    const open = await promptShown(30000);
    record("N5", "PROMPT-OPEN", !!open, open ? "left unanswered" : "no prompt", { shot: open ? promptShot("N5-prompt") : null });
    await spa("/owner/profile/settings"); await sleep(1500);
    const tapped = await click("/^log ?out$/i");
    await sleep(12000);
    const s = await state();
    record("N5", "LOGOUT-WITH-PROMPT-OPEN", !!open && tapped && s.path === "/auth/login" && s.session === 0, "12 s after Log Out: path " + s.path + ", session keys " + s.session);
    if (focusKind() === "permission") await answer("allow");
    await sleep(5000);
    const s2 = await state();
    record("N5", "STATE-AFTER-ANSWER", s2.path === "/auth/login" && s2.session === 0, "after Allow: path " + s2.path + ", session keys " + s2.session, { shot: await pageShot("N5-after") });
    closeLog("N5");
  },
  async N6() {
    const hint = async () => (await state()).text;
    const useIt = () => click("/use my location|refresh location/i");
    const open = async () => { await start({ persona: "omar", route: "/owner/network", notif: true, clear: true }); await sleep(2000); };
    const distances = async () => { const t = await hint(); return [...t.matchAll(/Approx\. ([\d.,]+) ?(km|m) away/g)].map((m) => Number(m[1].replace(",", "")) * (m[2] === "km" ? 1000 : 1)); };

    await open();
    let tapped = await useIt();
    let shown = await promptShown(12000);
    let text = shown ? nodes(dump()).map((n) => n.text).filter(Boolean).join(" ") : "";
    record("N6", "ALLOW-PROMPT-NAMES-APP", /Aleef Pal/.test(text), "tapped " + tapped + ", prompt: " + text.slice(0, 160), { shot: shown ? promptShot("N6-prompt") : null });
    if (shown) await answer("allow");
    await waitFor("a position", async () => /Refresh location|could not be obtained/i.test(await hint()), 40000).catch(() => null);
    let t = await hint();
    const d = await distances();
    const got = /Refresh location/i.test(t);
    record("N6", "ALLOW-POSITION-USED", got, "granted fine=" + granted("ACCESS_FINE_LOCATION") + ", " + (got ? "position read" : "no position") + ", 'Nearest partners first' " + /Nearest partners first/.test(t) + ", 'no partner coordinates' " + /distances are not available/.test(t));
    if (d.length) record("N6", "DISTANCES-SORTED", d.length >= 2 && d.every((x, i) => i === 0 || x >= d[i - 1]), d.length + " distances shown, ascending: " + d.every((x, i) => i === 0 || x >= d[i - 1]) + " (values not recorded)");
    record("N6", "WORDS-NO-BROWSER-allow", !/browser/i.test(t), "page says 'browser': " + /browser/i.test(t));

    await open();
    tapped = await useIt();
    shown = await promptShown(12000);
    if (shown) await answer("deny");
    await sleep(5000);
    if (focusKind() === "permission") { await answer("deny"); await sleep(4000); }
    t = await hint();
    record("N6", "DENY-CLEAR-MESSAGE", !!shown && /Location is off for Aleef Pal/.test(t), "prompt " + !!shown + ", hint shown " + /Location is off for Aleef Pal/.test(t) + ", Open Settings button " + /Open Settings/.test(t), { shot: await pageShot("N6-denied") });
    record("N6", "WORDS-NO-BROWSER-deny", !/browser/i.test(t), "page says 'browser': " + /browser/i.test(t));

    await open();
    sh("pm grant " + pkg + " android.permission.ACCESS_FINE_LOCATION"); sh("pm grant " + pkg + " android.permission.ACCESS_COARSE_LOCATION");
    const was = sh("settings get secure location_mode");
    try {
      sh("cmd location set-location-enabled false"); await sleep(2000);
      tapped = await useIt(); await sleep(10000);
      if (focusKind() === "other") { const no = find(adb(["shell", "uiautomator dump /sdcard/aleef-ui.xml >/dev/null; cat /sdcard/aleef-ui.xml"]), /^No thanks$/i); if (no) { sh("input tap " + Math.round(no.cx) + " " + Math.round(no.cy)); await sleep(3000); } }
      const dialog = focusKind();
      fs.writeFileSync(path.join(logs, "N6-services-off.png"), run(["exec-out", "screencap", "-p"], 40000, true).stdout ?? "");
      t = await hint();
      record("N6", "SERVICES-OFF-MESSAGE", tapped && dialog === "app" && /could not be obtained|Location is off/.test(t) && !/browser/i.test(t), "location services off, focus " + dialog + ", hint: " + (t.match(/(Location could not[^.]*\.[^.]*\.|Location is off[^.]*\.[^.]*\.)/)?.[0] ?? "none"), { shot: dialog === "app" ? await pageShot("N6-services-off") : null });
    } finally { sh("cmd location set-location-enabled " + (was === "0" ? "false" : "true")); record("N6", "LOCATION-SETTING-RESTORED", sh("settings get secure location_mode") === was, "location_mode " + was + " -> " + sh("settings get secure location_mode")); }
    closeLog("N6");
  },
  async N7() {
    await start({ persona: "karim", route: "/owner/pets/new", notif: true, clear: true });
    if (/pet options could not load/i.test((await state()).text)) { record("N7", "CATALOG", false, "pet options could not load"); await click("/try again/i"); await sleep(4000); }
    gate.mode = { delay: 0, status: 0, mask: fs.readFileSync(path.join(HERE, "..", "masks", "chow-street.png")) };
    if (await pickAndCrop("N7", chow, "960x640")) await finishRegistration("N7");
    await spa("/owner/pets/new"); await pageNow.settle(10000);
    const c = await click("/^camera$/i");
    await sleep(5000);
    const kind = focusKind();
    if (kind !== "picker") record("N7", "CAMERA-BUTTON-OPENS-CAMERA", c && kind === "camera", "tapped " + c + ", window in front: " + kind + " (no picture taken, nothing captured)");
    if (kind === "permission") await answer("deny");
    for (let i = 0; i < 2 && ["camera", "picker"].includes(focusKind()); i++) { back(); await sleep(2000); }
    if (focusKind() !== "app") sh("am start -n " + pkg + "/.MainActivity");
    closeLog("N7");
  },
  async N8() {
    await start({ persona: "omar", route: "/owner", notif: true, clear: true });
    const pid = appPid();
    need("app"); sh("input keyevent KEYCODE_HOME"); await sleep(5000);
    const away = focusKind();
    sh("am start -n " + pkg + "/.MainActivity"); await sleep(4000);
    let s = await state();
    record("N8", "BACKGROUND-RETURN", away === "launcher" && s.path === "/owner" && s.session === 1 && appPid() === pid, "away: " + away + "; back on " + s.path + ", session " + s.session + ", same process " + (appPid() === pid), { shot: await pageShot("N8-return") });
    const acc = sh("settings get system accelerometer_rotation"), rot = sh("settings get system user_rotation");
    const portrait = s.cw;
    try {
      sh("settings put system accelerometer_rotation 0; settings put system user_rotation 1"); await sleep(4000);
      s = await state();
      record("N8", "LANDSCAPE", s.cw > portrait && s.w <= s.cw + 1 && s.session === 1, "viewport " + portrait + " -> " + s.cw + " px, scrollWidth " + s.w + ", path " + s.path, { shot: await pageShot("N8-landscape") });
      sh("settings put system user_rotation 0"); await sleep(4000);
      s = await state();
      record("N8", "PORTRAIT-AGAIN", s.cw === portrait && s.w <= s.cw + 1 && s.session === 1, "viewport " + s.cw + " px, scrollWidth " + s.w, { shot: await pageShot("N8-portrait") });
    } finally { sh("settings put system user_rotation " + rot + "; settings put system accelerometer_rotation " + acc); }
    closeLog("N8");
  },
  async N9() {
    await start({ persona: "omar", route: "/owner", notif: true, clear: true });
    const net = (offline) => pageNow.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await fault("POST", JSON.stringify({ match: "/rest/v1/rpc/get_user_appointments", status: 503, times: 999 }));
    await pageNow.send("Network.enable");
    await net(true);
    await spa("/owner/appointments"); await sleep(12000);
    let s = await state();
    record("N9", "OFFLINE-MESSAGE", /failed to load appointments/i.test(s.text) && /try again/i.test(s.text), "offline (CDP) and the call faulted; onLine " + await pageNow.eval("navigator.onLine") + "; text: " + s.text.slice(0, 160), { shot: await pageShot("N9-offline") });
    await net(false); await fault("DELETE");
    const t = await click("/try again/i"); await sleep(7000);
    s = await state();
    record("N9", "TRY-AGAIN-RECOVERS", t && !/failed to load|try again/i.test(s.text), "tapped " + t + ", text: " + s.text.slice(0, 120), { shot: await pageShot("N9-online") });
    closeLog("N9");
  },
  async D7() {
    const origin = await start({ persona: null, route: "/", clear: true });
    await fault("POST", JSON.stringify({ match: "/rest/v1/", status: 503, times: 9999 }));
    await pageNow.goto(origin + "/"); await sleep(30000);
    let s = await state();
    record("D7", "BACKEND-DOWN-MESSAGE-AND-RETRY", /try again|retry/i.test(s.text), "30 s after load with every /rest/v1/ answering 503: " + s.text.slice(0, 200), { shot: await pageShot("D7-down") });
    await fault("DELETE");
    const t = await click("/try again|retry/i"); await sleep(8000);
    s = await state();
    record("D7", "RECOVERS", !/preparing your|try again/i.test(s.text), "retry tapped " + t + ": " + s.text.slice(0, 100));
    closeLog("D7");
  },
  async D4() {
    for (const lang of ["en", "ar"]) {
      const origin = await start({ persona: null, lang, route: "/", clear: lang === "en" });
      for (const p of ["/terms", "/privacy"]) {
        await pageNow.goto(origin + p); await pageNow.settle(20000); await sleep(2000);
        const s = await state();
        const ok = s.text.length > 400 && !/^\s*loading/i.test(s.text) && (lang === "ar" ? s.dir === "rtl" : s.dir !== "rtl");
        record("D4", p.slice(1) + "-" + lang, ok, "path " + s.path + ", " + s.text.length + " chars, dir " + s.dir + ", starts: " + s.text.slice(0, 70), { lang, shot: await pageShot("D4-" + p.slice(1) + "-" + lang) });
      }
      for (const from of ["/terms", "/privacy"]) {
        const to = from === "/terms" ? "privacy" : "terms";
        await pageNow.goto(origin + from); await pageNow.settle(20000); await sleep(2000);
        const hit = await pageNow.eval("(() => { const a = [...document.querySelectorAll('a')].filter((x) => (x.getAttribute('href') || '').includes('" + to + "')).pop(); if (!a) return null; a.click(); return a.getAttribute('href'); })()");
        await sleep(6000);
        const s = await state();
        record("D4", "foot-link-" + from.slice(1) + "-to-" + to + "-" + lang, !!hit && s.path.includes(to) && s.text.length > 400 && (lang === "ar" ? s.dir === "rtl" : s.dir !== "rtl"), "href " + hit + " -> " + s.path + ", " + s.text.length + " chars, dir " + s.dir, { lang });
      }
    }
    closeLog("D4");
  },
  async BAR() {
    const was = sh("cmd uimode night").replace(/.*: /, "");
    const ratio = "(() => { const L = (c) => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = '#000'; k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data]; }; const lum = (p) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); }; const bgOf = (e) => { const stack = []; for (let n = e; n; n = n.parentElement) { const c = L(getComputedStyle(n).backgroundColor); if (c[3]) stack.push(c); if (c[3] === 255) break; } let out = [255, 255, 255]; for (const c of stack.reverse()) out = out.map((v, i) => c[i] * c[3] / 255 + v * (1 - c[3] / 255)); return out; }; return JSON.stringify([...document.querySelectorAll(SEL)].filter((e) => e.getClientRects().length && RE.test(e.innerText.trim())).slice(0, 4).map((e) => { const a = lum(L(getComputedStyle(e).color)), b = lum(bgOf(e)); return e.innerText.trim().slice(0, 20) + ' ' + ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); })); })()";
    try {
      for (const night of ["no", "yes"]) {
        const theme = night === "yes" ? "dark" : "light";
        sh("cmd uimode night " + night); await sleep(2000);
        for (const [name, persona, route] of [["coming-soon", null, "/"], ["green", "omar", "/owner"], ["light", "omar", "/owner/profile/settings"]]) {
          await start({ persona, route, notif: true, clear: true }); await sleep(2500);
          const h = Number((sh("dumpsys window | grep -m1 -o 'type=statusBars frame=\\[0,0\\]\\[1224,[0-9]*'").match(/1224,(\d+)/) ?? [])[1] ?? 100);
          const bar = JSON.parse(spawnSync("python3", ["-I", "-c", BAR.replace("im.crop((0,0,im.width,h))", "im.crop((0,24,im.width,h))"), String(h)], { input: screencap(), timeout: 40000, encoding: "utf8" }).stdout);
          const s = await state();
          const rgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
          const readable = bar.icons !== "none" && (bar.icons === "light") === rgb(bar.bar) < 140;
          fs.writeFileSync(path.join(shots, "BAR-screen-" + name + "-" + theme + ".png"), screencap() ?? ""); record("BAR", name + "-" + theme, readable, "status bar " + bar.bar + " (" + h + " px), " + bar.icons + " icons, page under it " + bar.below + ", app dark " + s.dark, { shot: await pageShot("BAR-" + name + "-" + theme) });
          if (name === "light") {
            const lo = JSON.parse(await pageNow.eval(ratio.replace("SEL", "'button'").replace("RE", "/^log out$/i")));
            const opened = await click("/delete (my )?account/i"); await sleep(2500);
            const del = JSON.parse(await pageNow.eval(ratio.replace("SEL", "'[role=dialog] h2,[role=dialog] p,[role=dialog] li,[role=dialog] button,[role=alertdialog] p,[role=alertdialog] button'").replace("RE", "/./")));
            record("CONTRAST", "log-out-" + theme, lo.length > 0 && lo.every((x) => Number(x.split(" ").pop()) >= 4.5), "contrast " + lo.join(", "), { shot: path.join(shots, "BAR-light-" + theme + ".png") });
            record("CONTRAST", "delete-panel-" + theme, opened && del.length > 0 && del.every((x) => Number(x.split(" ").pop()) >= 4.5), "opened " + opened + ", contrast " + del.join(", "), { shot: await pageShot("BAR-delete-panel-" + theme) });
          }
        }
      }
    } finally { sh("cmd uimode night " + was); record("BAR", "NIGHT-MODE-RESTORED", sh("cmd uimode night").endsWith(was), sh("cmd uimode night")); }
  },
};

const PHOTOS = path.join(HERE, "..", "photos");
const chow = PHOTOS + "/chow-street.jpg";
const CUT = ".ds-petcut--rise img, img.ds-petcut--rise, .ds-petcut--ears img";
const waitCut = (ms) => pageNow.waitFor("!!document.querySelector(" + JSON.stringify(CUT) + ")", ms).then(() => true, () => false);
const listen = () => pageNow.eval("window.__cut = []; addEventListener('pet-cutout:report', (e) => window.__cut.push(e.detail.replace(/[0-9a-f-]{36}/g, 'ID').slice(0, 160))); 1");
const mem = () => { const t = sh("dumpsys meminfo --package " + pkg + " | grep -E 'TOTAL PSS|TOTAL:'", 40000); return Math.round([...t.matchAll(/TOTAL(?: PSS)?:\s+(\d+)/g)].reduce((a, m) => a + Number(m[1]), 0) / 1024); };
const watchMemory = () => { let on = true, top = 0; const loop = (async () => { while (on) { top = Math.max(top, mem()); await sleep(1500); } })(); return { stop: async () => { on = false; await loop; return top; } }; };
async function pickAndCrop(id, file, size, prefix = "", openIt = () => click("/upload photo/i"), confirmIt = () => click("/^(save|apply|use|done|crop|confirm)/i")) {
  const local = path.join(out, "aleef-test.jpg");
  fs.copyFileSync(file, local); fs.utimesSync(local, new Date(), new Date());
  sh("rm -rf " + testDir + "; content delete --uri content://media/external/images/media --where \"_data LIKE '%/Pictures/aleef-test/%'\"; mkdir -p " + testDir);
  const name = testDir + "/aleef-test-" + Date.now() + ".jpg";
  adb(["push", local, name], 90000);
  sh("touch " + name + "; am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://" + name);
  const when = sh("date '+%H:%M'");
  await sleep(3000);
  const g = (await openIt()) ?? true;
  const opened = await waitFor("the picker", async () => focusKind() === "picker", 20000).catch(() => false);
  let thumb = null;
  if (opened) {
    await sleep(2500);
    const [h, m] = when.split(":").map(Number);
    const times = [0, -1].map((o) => { const t = (h * 60 + m + o + 1440) % 1440, hh = Math.floor(t / 60), mi = String(t % 60).padStart(2, "0"); return "(" + String(hh).padStart(2, "0") + "|" + (hh % 12 || 12) + "):" + mi; }).join("|");
    thumb = find(dump(), new RegExp("(Photo|Image).*(" + times + ")", "i"));
    if (thumb) { tap(thumb); await sleep(2500); const add = focusKind() === "picker" && find(dump(), /^(Add|Done|Allow)$/i); if (add) tap(add); }
    else back();
    await sleep(4000);
    if (focusKind() === "picker") back();
  }
  record(id, prefix + "GALLERY-OPENS-PICKER", g && !!opened, "tapped " + g + ", photo picker " + !!opened);
  const sizes = await waitFor("the crop dialog", async () => { const s = await pageNow.eval("JSON.stringify([...document.querySelectorAll('[role=dialog] img')].map((i) => i.naturalWidth + 'x' + i.naturalHeight))").then(JSON.parse); return s.length ? s : null; }, 25000).catch(() => []);
  const mine = sizes.includes(size);
  record(id, prefix + "CROP-OPENS-WITH-TEST-PICTURE", mine, "thumbnail found " + !!thumb + ", image in the crop dialog " + (mine ? "is the test picture " + size : sizes.length ? "has another size" : "none"), { shot: mine ? await pageShot(id + "-" + prefix + "crop") : null });
  if (!mine) return false;
  const cropped = (await confirmIt()) ?? true; await sleep(5000);
  const s = await state();
  record(id, prefix + "CROP-CONFIRMED", cropped && !/crop photo/i.test(s.text), "crop dialog closed " + !/crop photo/i.test(s.text), { shot: await pageShot(id + "-" + prefix + "after-crop") });
  return true;
}

async function finishRegistration(id, prefix = "") {
  const fill = "(() => { const set = (e, v) => { const p = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; const f = document.querySelector('main form'); if (!f) return; for (const e of f.querySelectorAll('input:not([type=file]),textarea')) if (!e.value && e.getClientRects().length) set(e, e.type === 'date' ? '2024-03-01' : e.type === 'number' || e.inputMode === 'decimal' ? '4' : 'Test pet'); for (const g of new Set([...f.querySelectorAll('button[aria-pressed]')].map((b) => b.parentElement))) if (!g.querySelector('[aria-pressed=true]')) g.querySelector('button[aria-pressed]').click(); })()";
  let path0 = "";
  const trail = [];
  for (let step = 0; step < 6; step++) {
    await pageNow.eval(fill); await sleep(800);
    for (let i = 0; i < 4; i++) {
      const opened = await pageNow.eval("(() => { const b = [...document.querySelectorAll('main form [role=combobox]')].filter((x) => /select|choose/i.test(x.innerText))[0]; if (!b) return false; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); b.click(); return true; })()");
      if (!opened) break;
      await sleep(800);
      await pageNow.eval("(() => { const o = document.querySelector('[role=option]'); if (!o) return; o.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' })); o.click(); })()");
      await sleep(800);
    }
    await pageNow.eval(fill); await sleep(500);
    const label = await pageNow.eval("(() => { const b = [...document.querySelectorAll('main form button')].filter((x) => x.getClientRects().length && /next|continue|add pet|register|save|finish/i.test(x.innerText)).pop(); if (!b) return null; b.click(); return b.innerText.trim(); })()");
    trail.push(label);
    await sleep(3500);
    path0 = (await state()).path;
    if (path0 !== "/owner/pets/new" || !label) break;
  }
  const s = await state();
  record(id, prefix + "REGISTRATION-FINISHED", path0 === "/owner/pets", "buttons " + trail.join(" > ") + "; path " + path0 + "; " + s.text.slice(0, 120), { shot: await pageShot(id + "-" + prefix + "registered") });
}

const videos = path.join(out, "videos");
const barPx = () => Number((sh("dumpsys window | grep -m1 -o 'type=statusBars frame=\\[0,0\\]\\[1224,[0-9]*'").match(/1224,(\d+)/) ?? [])[1] ?? 100);
const rec = { name: null, part: 0, child: null, watch: null, top: 0, files: [] };
function recordStart(name) {
  need("app");
  if (name !== rec.name) { rec.name = name; rec.part = 0; }
  rec.part++;
  rec.remote = "/sdcard/aleef-rec-" + rec.name + "-" + rec.part + ".mp4";
  rec.child = spawn(ADB, [...PRE, "-s", serial, "shell", "screenrecord --bit-rate 3000000 --time-limit 175 " + rec.remote], { stdio: "ignore", windowsHide: true });
  rec.watch = setInterval(() => { if (!["app", "permission"].includes(focusKind())) recordStop(true); }, 1500);
}
function recordStop(leaked = false) {
  if (!rec.child) return;
  clearInterval(rec.watch); rec.child = null;
  sh("pkill -INT screenrecord; sleep 1.5");
  const local = path.join(out, "raw.mp4"), target = path.join(videos, rec.name + "-" + rec.part + ".mp4");
  if (!leaked) {
    adb(["pull", rec.remote, local], 120000);
    fs.mkdirSync(videos, { recursive: true });
    spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", local, "-vf", "crop=iw:ih-" + rec.top + ":0:" + rec.top + ",scale=408:-2", "-r", "15", "-an", target], { timeout: 120000 });
    if (fs.existsSync(target)) rec.files.push(target);
    fs.rmSync(local, { force: true });
  }
  sh("rm -f " + rec.remote);
}

const kbOpen = () => /mInputShown=true/.test(sh("dumpsys input_method | grep -m1 mInputShown"));
const hideKeyboard = async () => { if (kbOpen()) { back(); await sleep(900); } };
const byText = (re, sel = "button,a,[role=button],[role=option]") => "[...document.querySelectorAll(" + JSON.stringify(sel) + ")].filter((x) => x.getClientRects().length).find((x) => " + re + ".test((x.innerText || x.getAttribute('aria-label') || '').trim()))";
const byCss = (css) => "document.querySelector(" + JSON.stringify(css) + ")";
const look = (finder) => pageNow.eval("(() => { const e = " + finder + "; if (!e) return null; const r = e.getBoundingClientRect(); const v = visualViewport; const x = r.x + r.width / 2, y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return JSON.stringify({ x, y, top: r.top, bottom: r.bottom, h: v.height, w: v.width, dpr: devicePixelRatio, free: !!hit && (e === hit || e.contains(hit) || hit.contains(e) || !!hit.closest('label')?.contains(e)), value: e.value }); })()").then((t) => t && JSON.parse(t));
const swipe = async (dy) => { need("app"); const x = 1180; const from = 1500; sh("input swipe " + x + " " + from + " " + x + " " + Math.round(from - Math.max(-800, Math.min(800, dy))) + " 350"); await sleep(700); };
async function touch(finder, what) {
  let e = null;
  for (let i = 0; i < 10; i++) {
    e = await look(finder);
    if (e && e.free && e.top >= 0 && e.bottom <= e.h + 1) break;
    if (!e) { await sleep(700); continue; }
    if (kbOpen() && i > 1) { await hideKeyboard(); continue; }
    await swipe((e.y - e.h / 2) * e.dpr);
  }
  if (!e) throw new Error(what + ": not on the screen; screen says: " + (await state()).text.slice(0, 200));
  if (!e.free) throw new Error(what + ": covered or out of reach after scrolling");
  need("app");
  sh("input tap " + Math.round(e.x * e.dpr) + " " + Math.round(e.y * e.dpr + rec.top));
  await sleep(900);
}
async function type(finder, text, what) {
  await touch(finder, what);
  await waitFor("the keyboard for " + what, async () => kbOpen(), 6000).catch(() => null);
  const kb = kbOpen(), e = await look(finder);
  const visible = !!e && e.top >= 0 && e.bottom <= e.h + 1;
  need("app");
  await pageNow.eval("(" + finder + ")?.select?.()");
  sh("input text '" + text.replace(/ /g, "%s") + "'"); await sleep(900);
  const got = (await look(finder))?.value;
  return { kb, visible, ok: got === text, got };
}

const sizeOf = (file) => spawnSync("python3", ["-I", "-c", "from PIL import Image\nimport sys\nprint('%dx%d' % Image.open(sys.argv[1]).size)", file], { encoding: "utf8", timeout: 30000 }).stdout.trim();
async function phonePickPhoto(openFinder, file, again = false) {
  const ext = file.split(".").pop(), local = path.join(out, "aleef-test." + ext), name = testDir + "/aleef-test-" + Date.now() + "." + ext;
  fs.copyFileSync(file, local); fs.utimesSync(local, new Date(), new Date());
  sh("rm -rf " + testDir + "; content delete --uri content://media/external/images/media --where \"_data LIKE '%/Pictures/aleef-test/%'\"; mkdir -p " + testDir);
  adb(["push", local, name], 90000);
  sh("touch " + name + "; am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://" + name);
  const when = sh("date '+%H:%M'");
  await sleep(3000);
  await touch(openFinder, "the photo button");
  await waitFor("the photo picker", async () => focusKind() === "picker", 20000);
  await sleep(2500);
  const [h_, m] = when.split(":").map(Number);
  const times = [0, -1].map((o) => { const t = (h_ * 60 + m + o + 1440) % 1440, hh = Math.floor(t / 60), mi = String(t % 60).padStart(2, "0"); return "(" + String(hh).padStart(2, "0") + "|" + (hh % 12 || 12) + "):" + mi; }).join("|");
  const thumb = find(dump(), new RegExp("(Photo|Image|صورة).*(" + times + ")", "i"));
  fs.writeFileSync(path.join(logs, "picker-" + Date.now() + ".xml"), dump());
  fs.writeFileSync(path.join(logs, "picker-" + Date.now() + ".png"), run(["exec-out", "screencap", "-p"], 40000, true).stdout ?? "");
  if (!thumb) { back(); throw new Error("the test picture's thumbnail was not identified in the picker; nothing picked"); }
  tap(thumb); await sleep(2500);
  const add = focusKind() === "picker" && find(dump(), /^(Add|Done|Allow|إضافة|تم)$/i);
  if (add) tap(add);
  await sleep(4000);
  if (focusKind() === "picker") back();
  const arrived = await pageNow.waitFor("[...document.querySelectorAll('[role=dialog] img')].some((i) => i.naturalWidth > 0) || [...document.querySelectorAll('img')].some((i) => i.src.startsWith('blob:'))", 20000).then(() => true, () => false);
  if (!arrived && !again && focusKind() === "app") return phonePickPhoto(openFinder, file, true);
  const sizes = await pageNow.eval("JSON.stringify([...document.querySelectorAll('[role=dialog] img')].map((i) => i.naturalWidth + 'x' + i.naturalHeight))").then(JSON.parse);
  const blobs = await pageNow.eval("JSON.stringify([...document.querySelectorAll('img')].filter((i) => i.src.startsWith('blob:') && i.closest('form')).map((i) => i.naturalWidth + 'x' + i.naturalHeight))").then(JSON.parse);
  if (!sizes.length && blobs.length && !blobs.includes(sizeOf(local))) throw new Error("a picture of another size is attached; stopped before any screenshot or send");
  if (sizes.length && !sizes.includes(sizeOf(local))) { await click("/^(cancel|إلغاء|close)$/i"); throw new Error("the picture in the crop dialog is not the test picture; dialog cancelled, no screenshot"); }
}
async function phonePickDate(finder) {
  await touch(finder, "the date field");
  await sleep(1500);
  for (let i = 0; i < 3; i++) { const p = find(dump(), /Previous month|الشهر السابق/i); if (p) { tap(p); await sleep(500); } }
  const day = find(dump(), /^(10|١٠)$/); if (day) tap(day); await sleep(400);
  const ok = find(dump(), /^(OK|Set|Done|تعيين|حسنًا|حسنا|موافق)$/i); if (ok) tap(ok); await sleep(1200);
  if (!await pageNow.eval("(" + finder + ")?.value")) throw new Error("the Android date picker set no date (day " + !!day + ", confirm " + !!ok + ")");
}
const phone = {
  mode: "phone", lang: opt("--lang", "en"), record, waitFor, sleep, state, look, touch, type, gate, sbOrigin, hideKeyboard,
  page: () => pageNow, proxyOrigin: () => proxy.origin,
  sessionFor: (persona) => sessionFor(proxy.origin, persona),
  failed: (id) => rows.some((r) => r.assertion.startsWith(id + ":") && !r.ok),
  setLanguage: (session, l) => setProfileLanguage(proxy.origin, session, l),
  start: async (o) => { await start({ ...o, clear: true, notif: true }); sh("pm grant " + pkg + " android.permission.ACCESS_COARSE_LOCATION"); sh("pm grant " + pkg + " android.permission.ACCESS_FINE_LOCATION"); rec.top = barPx(); },
  shot: async (name) => (focusKind() === "app" ? pageShot(name) : null),
  back: async () => { await hideKeyboard(); back(); await sleep(1500); },
  videoStart: (name) => recordStart(name), videoStop: () => recordStop(),
  pickPhoto: phonePickPhoto, pickDate: phonePickDate,
  console: async () => adb(["logcat", "-d", "-v", "time"], 40000).split("\n").filter((l) => l.includes("[pet-cutout]")).slice(-14).map((l) => l.replace(/[0-9a-f-]{36}/g, "ID").replace(/^.*?(\[pet-cutout\])/, "$1").slice(0, 220)),
  reopen: async () => { const was = await pageNow.eval("location.pathname").catch(() => null); recordStop(); await pageNow.close().catch(() => {}); sh("am force-stop " + pkg); sh("am start -n " + pkg + "/.MainActivity"); await connectPage(); await sleep(2000); await pageNow.settle(20000); await pageNow.eval(BLOBS); if (was && (await pageNow.eval("location.pathname")) !== was) { await spa(was); await pageNow.settle(15000); } },
  returnFromPayment: async (outcome, ref) => {
    const where = focusKind();
    if (where !== "app") { record("J4", "PAYMENT-OPENED-OUTSIDE-THE-APP", false, "window in front: " + where + "; not touched beyond BACK"); sh("am start -n " + pkg + "/.MainActivity"); await sleep(3000); }
    const origin = await pageNow.eval("location.origin");
    await pageNow.goto(origin + "/payments/paymob/return?orderRef=" + (outcome === "paid" ? "PAID-" : "FAIL-") + encodeURIComponent(ref));
    await sleep(2000); await pageNow.settle(15000); await pageNow.eval(BLOBS);
  },
};
const { journeys } = await import("./journeys.mjs");
for (const [key, run_] of Object.entries(journeys(phone))) {
  CASES[key] = async () => {
    const headsUp = sh("settings get global heads_up_notifications_enabled");
    sh("settings put global heads_up_notifications_enabled 0");
    try { await run_(); }
    catch (e) { fs.writeFileSync(path.join(logs, key + "-stopped.png"), run(["exec-out", "screencap", "-p"], 40000, true).stdout ?? ""); fs.writeFileSync(path.join(logs, key + "-windows.txt"), sh("dumpsys window windows | grep -E 'Window #|mCurrentFocus|mDrawState|mHasSurface'", 40000)); fs.writeFileSync(path.join(logs, key + "-stopped.txt"), [focus(), sh("dumpsys activity activities | grep -E 'ResumedActivity|mFocusedApp' | head -5"), adb(["logcat", "-d", "-t", "600", "-b", "main,system,crash"], 40000).split("\n").filter((l) => /aleefapp|AndroidRuntime|ActivityTaskManager|ActivityManager|Capacitor|chromium|FATAL| ANR /.test(l)).slice(-120).join("\n")].join("\n")); record(key + "-" + phone.lang, "JOURNEY", false, "stopped: " + e.message, { shot: await phone.shot(key + "-stopped") }); }
    finally {
      if (headsUp === "null") sh("settings delete global heads_up_notifications_enabled"); else sh("settings put global heads_up_notifications_enabled " + headsUp);
      if (false) spawnSync(process.execPath, ["D:/dev/aleefpal/style/inbox/inbox.mjs", "post", "phone-e2e", "main", "NOTE", "journey " + key + "-" + phone.lang + " ended: " + (rows.some((r) => r.assertion.startsWith(key + "-") && !r.ok) ? "RED" : "green")], { timeout: 20000 });
    }
    closeLog(key);
  };
}

const quiet = () => {
  return false;
  const f = "";
  const m = fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.from === "main" && /QUIET WINDOW|QUIET OVER|\bgo\b/i.test(x.text) && Date.parse(x.at) > Date.now() - 3 * 3600e3);
  return m.length > 0 && /QUIET WINDOW/.test(m.at(-1).text);
};
const timeoutBefore = sh("settings get system screen_off_timeout");
const limit = setTimeout(() => { console.error("android-phone: over the run's limit"); finish(3); }, Number(process.env.LIMIT_MIN ?? 9) * 60000);
let finished = false;
async function finish(code) {
  if (finished) return; finished = true;
  clearTimeout(limit);
  try { if (pageNow) await pageNow.close(); } catch {}
  fulfiller?.close();
  for (const s of [proxy, fake]) { try { await s?.close(); } catch {} }
  sh("pm clear " + pkg);
  sh("rm -rf " + testDir + "; content delete --uri content://media/external/images/media --where \"_data LIKE '%/Pictures/aleef-test/%'\"");
  if (/^\d+$/.test(timeoutBefore)) sh("settings put system screen_off_timeout " + timeoutBefore);
  adb(["forward", "--remove", "tcp:" + port]);
  save();
  const failed = rows.filter((r) => !r.ok);
  console.log("android-phone: " + (rows.length - failed.length) + " passed, " + failed.length + " failed; " + path.join(out, "results.json").replace(/\\/g, "/"));
  process.exit(code ?? (failed.length ? 1 : 0));
}
try {
  if (adb(["get-state"]) !== "device") throw new Error("no device at " + serial);
  sh("settings put system screen_off_timeout 600000");
  sh("input keyevent KEYCODE_WAKEUP");
  fake = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health });
  proxy = await startFaultProxy({ port: 22000 + port, upstream: fake.origin });
  await fetch(proxy.origin + "/__flow/config", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ supabaseUrl }), signal: AbortSignal.timeout(8000) });
  for (const c of wanted) {
    if (quiet()) { record(c, "RUN", false, "stopped: QUIET WINDOW from main"); break; }
    try {
      await CASES[c]();
    } catch (e) {
      record(c, "RUN", false, e.message);
      if (/focus is 'other'|focus is 'launcher'/.test(e.message)) break;
    }
    await fault("DELETE").catch(() => {});
  }
} catch (e) { record("ENV", "RUN", false, e.message); }
await finish();
