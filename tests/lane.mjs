#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const RERUNS = 2;

export function failedTargets(results) {
  const bad = results.rows.filter((r) => !r.ok && !r.tag && r.assertion !== "MACHINE");
  return [...new Set(bad.map((r) => (r.route.startsWith("flow:") ? r.route.slice(5) : r.route)))].filter((t) => t !== "(run)");
}

export function verdictOf(first, reruns) {
  if (first === 0) return "GREEN";
  if (first !== 1) return "BROKEN";
  if (!Object.keys(reruns).length) return "RED";
  for (const codes of Object.values(reruns)) if (codes.length < RERUNS || codes.some((c) => c !== 0)) return "RED";
  return "FLAKY";
}

function attempt(runScript, args, out, limitMs) {
  fs.mkdirSync(out, { recursive: true });
  const r = spawnSync(process.execPath, [runScript, ...args, "--out", out], { encoding: "utf8", timeout: limitMs, maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(path.join(out, "run.log"), String(r.stdout ?? "") + String(r.stderr ?? ""));
  const code = r.error ? 3 : r.status ?? 3;
  let results = null;
  try { results = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8")); } catch {}
  return { code, results };
}

export function runLane({ runScript, args, out, limitMs = 50 * 60000 }) {
  const first = attempt(runScript, args, path.join(out, "attempt-1"), limitMs);
  const reruns = {};
  const logs = [];
  if (first.code === 1 && first.results) {
    const base = args.filter((a, i) => a !== "--only" && args[i - 1] !== "--only");
    for (const target of failedTargets(first.results)) {
      reruns[target] = [];
      for (let n = 1; n <= RERUNS; n++) {
        const dir = path.join(out, "rerun-" + target.replace(/[^a-z0-9]+/gi, "_") + "-" + n);
        const r = attempt(runScript, [...base, "--only", target], dir, limitMs);
        reruns[target].push(r.code);
        logs.push(path.relative(out, path.join(dir, "run.log")).split(path.sep).join("/"));
        if (r.code !== 0) break;
      }
    }
  }
  const verdict = verdictOf(first.code, reruns);
  if (first.results) fs.copyFileSync(path.join(out, "attempt-1", "results.json"), path.join(out, "results.json"));
  const summary = { verdict, firstExit: first.code, reruns, rerunLogs: logs, failedFirst: first.results ? failedTargets(first.results) : null };
  fs.writeFileSync(path.join(out, "lane-summary.json"), JSON.stringify(summary, null, 2) + "\n");
  return summary;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const argv = process.argv.slice(2);
  const split = argv.indexOf("--");
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 && (split < 0 || i < split) ? argv[i + 1] : undefined; };
  const runScript = opt("--run"), out = opt("--out");
  if (!runScript || !out || split < 0) { console.error("usage: lane.mjs --run <run.mjs> --out <dir> [--limit-min 50] -- <run.mjs arguments>"); process.exit(2); }
  const s = runLane({ runScript, args: argv.slice(split + 1), out: path.resolve(out), limitMs: Number(opt("--limit-min") ?? 50) * 60000 });
  console.log("lane: " + s.verdict + " (first run exit " + s.firstExit + (Object.keys(s.reruns).length ? "; re-runs " + JSON.stringify(s.reruns) : "") + ")");
  process.exit(s.verdict === "GREEN" ? 0 : s.verdict === "FLAKY" ? 4 : s.verdict === "RED" ? 1 : 2);
}
