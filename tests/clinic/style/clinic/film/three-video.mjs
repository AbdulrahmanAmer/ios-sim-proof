import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [FRAMES, OUT, DEVICE] = [...process.argv.slice(2, 4).map((one) => path.resolve(one)), process.argv[4]];
const PANEL = { phone: [390, 844], computer: [640, 400] }[DEVICE];
if (!PANEL) throw new Error("usage: three-video.mjs <frames> <out.mp4> phone|computer");
const FONT = (process.env.FONT ?? "C:/Windows/Fonts/segoeui.ttf").replace(":", "\\:");
const [WIDTH, HEIGHT] = PANEL, HEAD = 64, FOOT = 148, GAP = 24, FPS = 60, BEFORE = 100, STANDS = 1200;
const NAMES = { old: "Before (0.9.1)", live: "Live now (0.9.2)", trial: "New" };
const results = JSON.parse(fs.readFileSync(path.join(FRAMES, "versus.json"), "utf8")).filter(({ device }) => device === DEVICE);
const work = path.join(path.dirname(OUT), "three-work-" + DEVICE);
fs.mkdirSync(work, { recursive: true });
const ffmpeg = (...args) => { const run = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-threads", "1", ...args], { timeout: 180_000, encoding: "utf8" }); if (run.status !== 0) throw new Error("ffmpeg: " + (run.stderr || run.error)); };
const slashed = (file) => file.replaceAll("\\", "/");

function clip(engine, ready, length) {
  const dir = path.join(FRAMES, [DEVICE, engine, ready].join("-"));
  const shots = fs.readdirSync(dir).sort().map((name) => ({ name, at: Number(/_(-?\d+)\.jpg$/.exec(name)[1]) }));
  const first = Math.max(0, shots.findLastIndex(({ at }) => at <= -BEFORE)), used = shots.slice(first);
  const list = used.flatMap(({ name, at }, i) => {
    const from = i === 0 ? -BEFORE : at, to = used[i + 1]?.at ?? length;
    return ["file '" + slashed(path.join(dir, name)) + "'", "duration " + (Math.max(1, to - from) / 1000).toFixed(3)];
  });
  const file = path.join(work, engine + "-" + ready + ".txt");
  fs.writeFileSync(file, [...list, "file '" + slashed(path.join(dir, used.at(-1).name)) + "'"].join("\n"));
  return file;
}

const parts = [...new Set(results.map(({ ready }) => ready))].map((ready) => {
  const sides = Object.keys(NAMES).map((engine) => results.find((one) => one.engine === engine && one.ready === ready));
  const [old] = sides, waitOf = ({ shown, told }) => (shown - told) / 1000;
  const length = Math.max(...sides.map(({ done }) => done)) + STANDS, seconds = ((length + BEFORE) / 1000).toFixed(3), part = path.join(work, ready + ".mp4");
  const after = (time) => ((time + BEFORE) / 1000).toFixed(3), under = HEAD + HEIGHT, clock = "max(t-" + (BEFORE / 1000).toFixed(3) + "\\,0)";
  const tenths = "%{eif\\:trunc(" + clock + ")\\:d}.%{eif\\:mod(trunc((" + clock + ")*10)\\,10)\\:d} s";
  const verdictOf = (side) => { const gain = waitOf(old) - waitOf(side); return Math.abs(gain) < 0.05 ? "as before" : Math.abs(gain).toFixed(2) + " s " + (gain < 0 ? "SLOWER" : "faster") + " than before"; };
  const words = (side) => [
    ["text='" + NAMES[side.engine] + "'", "x=16", "y=14", "fontsize=28", "fontcolor=black"],
    ["text='" + tenths + "'", "x=w-tw-16", "y=14", "fontsize=28", "fontcolor=0x666666"],
    ["text='" + (ready ? "The page is ready at " + (ready / 1000).toFixed(1) + " s" : "The page is ready at once") + "'", "x=16", "y=" + (under + 12), "fontsize=22", "fontcolor=0x666666"],
    ["text='Wait after ready " + waitOf(side).toFixed(2) + " s'", "x=16", "y=" + (under + 48), "fontsize=28", "fontcolor=0x0b6b5f", "enable='gt(t," + after(side.shown) + ")'"],
    ...(side === old ? [] : [["text='" + verdictOf(side) + "'", "x=16", "y=" + (under + 94), "fontsize=28", "fontcolor=" + (verdictOf(side).includes("SLOWER") ? "0xc81e1e" : "0x0b6b5f"), "enable='gt(t," + after(Math.max(old.shown, side.shown)) + ")'"]]),
  ].map((one) => "drawtext=fontfile='" + FONT + "':" + one.join(":")).join(",");
  const panel = (side, i) => "[" + i + ":v]fps=" + FPS + ",scale=" + WIDTH + ":" + HEIGHT + ",setsar=1,pad=" + WIDTH + ":" + (HEAD + HEIGHT + FOOT) + ":0:" + HEAD + ":white," + words(side) + (i < sides.length - 1 ? ",pad=" + (WIDTH + GAP) + ":ih:0:0:white" : "") + "[p" + i + "]";
  ffmpeg(...sides.flatMap(({ engine }) => ["-f", "concat", "-safe", "0", "-i", clip(engine, ready, length)]),
    "-filter_complex", sides.map(panel).join(";") + ";" + sides.map((_, i) => "[p" + i + "]").join("") + "hstack=inputs=" + sides.length + ",format=yuv420p[v]",
    "-map", "[v]", "-t", seconds, "-r", String(FPS), "-c:v", "libx264", "-crf", "18", part);
  return part;
});
const all = path.join(work, "all.txt");
fs.writeFileSync(all, parts.flatMap((part) => [part, part]).map((part) => "file '" + slashed(part) + "'").join("\n"));
ffmpeg("-f", "concat", "-safe", "0", "-i", all, "-c", "copy", "-movflags", "+faststart", OUT);
console.log(OUT, fs.statSync(OUT).size);
