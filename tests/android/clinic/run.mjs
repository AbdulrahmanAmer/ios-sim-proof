import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { attach } from "../outputs/cdp.mjs";

const lang = process.argv[2];
const pkg = "com.aleefapp.clinicsapp";
const home = path.resolve("tests/clinic");
const out = path.resolve("proof");
fs.mkdirSync(out, { recursive: true });
const { loadWords } = await import(pathToFileURL(path.join(home, "style/clinic/flows/words.mjs")).href);
const words = loadWords(lang, path.join(home, "app/src"));
const t = (key) => {
  if (!words[key]) throw new Error("no word for " + key);
  return words[key];
};
const PET = { id: "a1111111-1111-4111-8111-111111111111", code: "A1111111", name: "Mishmish" };
const REQUEST_PET = "Rex";

const run = (cmd, args, ms = 60000, encoding = "utf8") => spawnSync(cmd, args, { encoding, timeout: ms, maxBuffer: 64 * 1024 * 1024 });
const adb = (args, ms) => { const r = run("adb", args, ms); return ((r.stdout || "") + (r.stderr || "")).replace(/\r/g, "").trim(); };
const sh = (command, ms) => adb(["shell", command], ms);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const focus = () => sh("dumpsys window | grep -m1 mCurrentFocus").split("\n")[0];
const front = () => focus().includes(pkg);
const shot = (name) => fs.writeFileSync(path.join(out, name + ".png"), run("adb", ["exec-out", "screencap", "-p"], 60000, "buffer").stdout ?? Buffer.alloc(0));
const rows = [];
const check = (name, ok, detail = "") => {
  const line = (ok ? "PASS " : "FAIL ") + name + "  " + String(detail).replace(/\s+/g, " ").slice(0, 400) + (ok ? "" : "  [" + focus().replace(/^.*u0 /, "").slice(0, 90) + "]");
  rows.push(line);
  console.log(line);
};
const note = (line) => { rows.push("NOTE " + line); console.log("NOTE " + line); };

const fake = spawn(process.execPath, ["--import", pathToFileURL(path.join(home, "style/clinic/fake/hook.mjs")).href, path.join(home, "preview/fake-supabase.mjs"), "clinic", "9100"], { cwd: home, stdio: ["ignore", fs.openSync(path.join(out, "fake.log"), "w"), fs.openSync(path.join(out, "fake.err"), "w")] });
const api = async (address, options = {}) => (await fetch("http://127.0.0.1:9100" + address, { ...options, signal: AbortSignal.timeout(15000) })).json().catch(() => null);

let page = null;
const connect = async () => {
  try { await page?.close(); } catch {}
  let pid = "";
  for (let i = 0; i < 40 && !pid; i++) { pid = sh("pidof " + pkg); if (!pid) await sleep(1000); }
  for (let i = 0; i < 40 && !sh("cat /proc/net/unix").includes("webview_devtools_remote_" + pid); i++) await sleep(1000);
  adb(["forward", "tcp:9222", "localabstract:webview_devtools_remote_" + pid]);
  for (let i = 0; i < 20; i++) {
    const targets = await fetch("http://127.0.0.1:9222/json", { signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => []);
    const target = targets.find((x) => x.type === "page");
    if (target) { page = await attach(target.webSocketDebuggerUrl); return; }
    await sleep(1000);
  }
  throw new Error("no page in the web view");
};
const open = async () => {
  sh("am start -n " + pkg + "/.MainActivity");
  for (let i = 0; i < 30 && !front(); i++) {
    await sleep(1000);
    if (i % 10 === 9) { sh("input keyevent KEYCODE_HOME"); await sleep(2000); sh("am start -n " + pkg + "/.MainActivity"); }
  }
};
const restart = async () => {
  sh("am force-stop " + pkg);
  await open();
  await connect();
};
const ev = (expression) => page.eval(expression);
const until = async (expression, ms = 30000) => {
  const end = Date.now() + ms;
  for (;;) {
    let value = false;
    try { value = await ev(expression); } catch {}
    if (value) return value;
    if (Date.now() > end) return false;
    await sleep(500);
  }
};
const booted = () => until("!document.getElementById('boot') && document.body.innerText.trim().length > 20", 45000);
const text = () => ev("document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300)");
const location = () => ev("location.pathname + location.search");
const go = async (address) => {
  await ev("(history.pushState({}, '', " + JSON.stringify(address) + "), dispatchEvent(new PopStateEvent('popstate')), 1)");
  await sleep(3000);
};
const MARK = `(name) => {
  document.querySelectorAll('[data-lane]').forEach((e) => e.removeAttribute('data-lane'));
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').replace(/\\s*\\*$/, '').trim();
  const names = (e) => [e.getAttribute('aria-label'), ...[...(e.labels || [])].map((l) => l.innerText), e.getAttribute('placeholder'), e.innerText].map(clean);
  const all = [...document.querySelectorAll('input, textarea, button, a[href], [role=tab]')].filter((e) => e.getClientRects().length && !e.disabled);
  const hit = all.find((e) => names(e).includes(name)) || all.find((e) => names(e).some((n) => n.startsWith(name)));
  hit?.setAttribute('data-lane', '1');
  hit?.scrollIntoView({ block: 'center' });
  return !!hit;
}`;
const named = async (name) => {
  if (!(await until("(" + MARK + ")(" + JSON.stringify(name) + ")", 12000))) throw new Error("no control named " + JSON.stringify(name) + " on " + (await location()) + ": " + (await text()));
  return "[data-lane]";
};
const webTop = () => {
  sh("uiautomator dump /sdcard/lane.xml");
  const xml = adb(["exec-out", "cat", "/sdcard/lane.xml"]);
  const m = xml.match(/class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/);
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
};
const finger = async (css) => {
  await sleep(600);
  const p = await ev("(() => { const r = document.querySelector(" + JSON.stringify(css) + ").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, d: devicePixelRatio }; })()");
  const [left, top] = webTop();
  sh("input tap " + Math.round(left + p.x * p.d) + " " + Math.round(top + p.y * p.d));
  await sleep(1500);
};
const keyboardUp = () => /mInputShown=true/.test(sh("dumpsys input_method | grep -m1 mInputShown"));
const keyboardTop = () => {
  const m = sh("dumpsys window InputMethod | grep -m3 'touchable region\\|mGivenContentInsets\\|Frames'").match(/touchable region=SkRegion\(\(\d+,(\d+),/);
  return m ? Number(m[1]) : null;
};
const fieldSeen = async (css, name) => {
  const up = keyboardUp();
  const p = await ev("(() => { const r = document.querySelector(" + JSON.stringify(css) + ").getBoundingClientRect(); return { bottom: r.bottom - visualViewport.offsetTop, height: visualViewport.height, d: devicePixelRatio }; })()");
  const [, top] = webTop();
  const edge = keyboardTop();
  const end = Math.round(top + p.bottom * p.d);
  shot(name);
  check(name, up && p.bottom <= p.height + 1 && (edge === null || end <= edge + 2), "keyboard up " + up + ", field ends at pixel " + end + ", keyboard begins at " + edge + ", visible height " + Math.round(p.height));
};
const SAFE = "(() => { const out = []; for (const e of document.querySelectorAll('header button, header a[href], h1, nav button, nav a[href]')) { const r = e.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && (r.top < -1 || (r.bottom > innerHeight + 1 && e.closest('nav')))) out.push((e.getAttribute('aria-label') || e.innerText || e.tagName).trim().slice(0, 20) + ' at ' + Math.round(r.top)); } return { sideways: document.documentElement.scrollWidth - innerWidth, out: out.slice(0, 5) }; })()";
const barsClear = async (name) => {
  const [, top] = webTop();
  const status = Number((sh("dumpsys window | grep -m1 'type=statusBars'").match(/frame=\[\d+,\d+\]\[\d+,(\d+)\]/) ?? [])[1] ?? NaN);
  const first = await ev("(() => { let best = 1e9; for (const e of document.querySelectorAll('header button, header a[href], h1')) { const r = e.getBoundingClientRect(); if (r.width && r.height && r.top >= -1) best = Math.min(best, r.top); } return best * devicePixelRatio; })()");
  const y = Math.round(top + first);
  check(name + "-under-status-bar", Number.isNaN(status) || first >= 1e9 || y >= status - 2, "first control at pixel " + y + ", status bar ends at " + status);
};
const screen = async (name, address, expected) => {
  await go(address);
  const seen = expected ? await until("document.body.innerText.includes(" + JSON.stringify(expected) + ")", 20000) : true;
  const layout = await ev(SAFE);
  shot(name);
  const at = await location();
  check(name, at.startsWith(address) && !!seen && layout.sideways <= 1 && layout.out.length === 0 && (await text()).length > 20, "on " + at + ", sideways " + layout.sideways + ", off screen [" + layout.out.join("; ") + "], says: " + (await text()).slice(0, 120));
  await barsClear(name);
};
const alive = () => adb(["get-state"], 15000) === "device";
const finish = () => {
  fs.writeFileSync(path.join(out, "lane.md"), "# clinic android " + lang + " api " + sdk + "\n\n" + rows.join("\n") + "\n");
  fake.kill();
  process.exit(rows.some((r) => r.startsWith("FAIL") || r.startsWith("NOT RUN")) ? 1 : 0);
};
const step = async (name, work) => {
  if (!alive()) { rows.push("NOT RUN from " + name + ": the emulator is gone"); finish(); }
  try {
    if (!front()) await open();
    await work();
  } catch (error) {
    shot(name + "-stopped");
    check(name, false, "stopped: " + error.message);
  }
  const bad = alive() ? sh("logcat -d -v time 2>/dev/null | grep -E -A2 'FATAL EXCEPTION|ANR in " + pkg + "' | grep -E 'Process: " + pkg + "|ANR in " + pkg + "' | head -3", 40000) : "";
  if (bad) check(name + "-no-crash", false, bad);
  adb(["logcat", "-c"]);
};

const sdk = sh("getprop ro.build.version.sdk");
adb(["reverse", "tcp:9100", "tcp:9100"]);
for (let i = 0; i < 60; i++) { try { await fetch("http://127.0.0.1:9100/__dev/calls", { signal: AbortSignal.timeout(2000) }); break; } catch { await sleep(1000); } }
await api("/__dev/reset", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
adb(["logcat", "-c"]);

await step("opens-and-film", async () => {
  sh("rm -f /sdcard/start.mp4");
  const filmed = process.env.LANE_FILM !== "off";
  note("start film recording " + (filmed ? "on" : "off"));
  const film = !filmed ? null : spawn("adb", ["shell", "screenrecord", "--time-limit", "12", "--bit-rate", "4000000", "/sdcard/start.mp4"], { stdio: "ignore" });
  await sleep(1500);
  await open();
  await connect();
  const hadBoot = await ev("!!document.getElementById('boot')").catch(() => false);
  const ended = await booted();
  if (film) {
    await new Promise((r) => { film.on("exit", r); setTimeout(r, 15000); });
    adb(["pull", "/sdcard/start.mp4", path.join(out, "start-film.mp4")]);
  }
  shot("start-end");
  check("opens", !!ended && front(), "page " + (await location()) + ": " + (await text()).slice(0, 100));
  check("start-film-ends", !!ended, "film layer present at first contact " + hadBoot + ", gone and page readable " + !!ended);
});

await step("language", async () => {
  await ev("(localStorage.setItem('i18nextLng', " + JSON.stringify(lang) + "), localStorage.setItem('permissions_asked', 'true'), 1)");
  await ev("(setTimeout(() => location.reload(), 100), 1)");
  await sleep(3000);
  await booted();
  check("language", (await ev("document.documentElement.dir")) === (lang === "ar" ? "rtl" : "ltr"), "dir " + (await ev("document.documentElement.dir")));
});

await step("sign-in", async () => {
  const patched = await api("/rest/v1/profiles", { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ language: lang }) });
  note("account language set to " + lang + " on " + (patched?.length ?? 0) + " profiles of the stand-in");
  await go("/auth/signin?form");
  const user = await named(t("signIn.identifier"));
  await page.type(user, "dummy.vet@example.invalid");
  const password = await named(t("signIn.password"));
  await finger(password);
  await fieldSeen("input[type=password]", "keyboard-password-field");
  await page.type("input[type=password]", "Dummy-Pass-1");
  if (keyboardUp()) { sh("input keyevent KEYCODE_BACK"); await sleep(1500); }
  check("back-closes-keyboard", !keyboardUp() && front() && (await location()).startsWith("/auth/"), "on " + (await location()));
  await page.click(await named(t("signIn.enter")));
  const inside = await until("location.pathname.startsWith('/app/')", 30000);
  await sleep(3000);
  if (/permissioncontroller/i.test(focus())) {
    shot("question-after-sign-in");
    note("a system question opens after sign-in: " + focus().replace(/^.*u0 /, "").slice(0, 100));
    sh("input keyevent KEYCODE_BACK");
    await sleep(2000);
  }
  check("sign-in", !!inside, "on " + (await location()) + ": " + (await text()).slice(0, 150));
});

await step("dashboard", () => screen("dashboard", "/app/dashboard"));
await step("pet-file", () => screen("pet-file", "/app/pets/" + PET.id, PET.name));
await step("appointments", () => screen("appointments", "/app/appointments"));

await step("appointment-accept", async () => {
  await api("/rest/v1/_requests?id=eq.rq1", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ created_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
  await go("/app/appointments?tab=requests");
  await page.click(await named(t("desk.answer.accept") + ": " + REQUEST_PET));
  await sleep(4000);
  const row = (await api("/rest/v1/_requests"))?.find((r) => r.id === "rq1");
  shot("appointment-accepted");
  check("appointment-accept", row?.status === "confirmed", "request rq1 in the stand-in: " + row?.status);
});

await step("scan-typed-id", async () => {
  await go("/app/scan");
  await page.type(await named(t("scanDesk.id_label")), PET.code);
  await page.click(await named(t("scanDesk.id_find")));
  const found = await until("document.body.innerText.includes(" + JSON.stringify(PET.name) + ")", 20000);
  shot("scan-found");
  check("scan-typed-id", !!found, (await text()).slice(0, 150));
});

await step("camera-at-tap", async () => {
  await go("/app/dashboard");
  await go("/app/scan");
  await sleep(3000);
  const asked = () => /permissioncontroller/i.test(focus());
  const before = asked();
  await finger(await named(t("scanDesk.camera_open")));
  await sleep(3000);
  const after = asked();
  shot("camera-after-tap");
  check("camera-asked-at-tap", !before && after, "system question before the tap " + before + ", after it " + after + ", granted " + /CAMERA: granted=true/.test(sh("dumpsys package " + pkg + " | grep 'android.permission.CAMERA'")));
  if (after) { sh("input keyevent KEYCODE_BACK"); await sleep(2000); }
});

await step("settings", () => screen("settings", "/app/settings"));

await step("back-key", async () => {
  await go("/app/dashboard");
  await go("/app/appointments");
  await go("/app/settings");
  sh("input keyevent KEYCODE_BACK");
  await sleep(3000);
  const first = front() ? await location() : "left the app";
  check("back-key", first.startsWith("/app/appointments"), "from settings, after appointments: " + first);
});

await step("push", async () => {
  const channels = sh("dumpsys notification | grep -A40 'AppSettings: " + pkg + "' | grep -o \"mId='[^']*'\" | head -5");
  const granted = sh("dumpsys package " + pkg + " | grep -m1 'android.permission.POST_NOTIFICATIONS: granted'");
  note("push: channels [" + channels.replace(/\n/g, " ") + "], " + granted.trim());
});

await step("offline-start", async () => {
  await sleep(5000);
  sh("svc wifi disable"); sh("svc data disable");
  adb(["reverse", "--remove", "tcp:9100"]);
  await restart();
  const drawn = await booted();
  await sleep(5000);
  shot("offline-start");
  check("offline-start", !!drawn && front(), "on " + (await location()) + ": " + (await text()).slice(0, 150));
  sh("svc wifi enable"); sh("svc data enable");
  adb(["reverse", "tcp:9100", "tcp:9100"]);
});

try { await page?.close(); } catch {}
finish();
