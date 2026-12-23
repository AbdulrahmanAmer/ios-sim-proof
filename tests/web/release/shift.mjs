import { spawnSync } from "node:child_process";
import fs from "node:fs";

const [now, out] = process.argv.slice(2);
const LIMIT = 0.02, ROUNDS = 5;
const film = fs.realpathSync("tests/web/release/film.mjs");
const seen = {};
let broken = 0;
const measure = (folder, env = {}) => {
  const run = spawnSync(process.execPath, [film, "--port", "9565", "--dist", now, "--out", folder, "--only", "home-ar-1440"], { encoding: "utf8", timeout: 400000, env: { ...process.env, ...env } });
  console.log("== " + folder + "\n" + (run.stdout ?? "") + (run.stderr ?? ""));
  const rows = JSON.parse(fs.readFileSync(folder + "/rows.json", "utf8"));
  if (rows.length !== 4 || rows.some((row) => !Number.isFinite(row.shift))) { console.log("RED  a start was not measured in " + folder); broken++; }
  return rows.filter((row) => Number.isFinite(row.shift));
};
for (let round = 1; round <= ROUNDS; round++) {
  const folder = out + "/run-" + round;
  for (const row of measure(folder)) (seen[row.key + " " + row.start] ??= []).push(row.shift);
  if (round > 1) for (const file of fs.readdirSync(folder)) if (file.endsWith(".png")) fs.rmSync(folder + "/" + file);
}
const planted = measure(out + "/planted", { PLANT_SHIFT: "1" });
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
let red = broken;
console.log("MEDIAN OF " + ROUNDS + ", limit " + LIMIT);
if (Object.keys(seen).length !== 4) red++;
for (const [at, list] of Object.entries(seen)) {
  const over = median(list) > LIMIT;
  if (list.length !== ROUNDS) red++;
  if (over) red++;
  console.log((over ? "RED  " : "ok   ") + at + ": " + median(list) + " [" + list + "]");
}
const caught = planted.length > 0 && planted.every((row) => row.shift > LIMIT);
console.log((caught ? "ok   " : "RED  ") + "planted shift: " + planted.map((row) => row.shift));
process.exit(red || !caught ? 1 : 0);
