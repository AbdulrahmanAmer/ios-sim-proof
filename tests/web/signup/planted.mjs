import { spawnSync } from "node:child_process";
import fs from "node:fs";

const { S2_MUTATE: fault, FLOW: flow, CHECK: check, SUITE: suite } = process.env;
if (!fault || !flow || !check || !suite) throw new Error("S2_MUTATE, FLOW, CHECK and SUITE are required");
fs.mkdirSync("proof/planted", { recursive: true });
const args = [suite + "/run.mjs", "--app", "tests/style/swarm/tools/apps/aleef-user-app.suite.json", "--tier", "flows", "--only", flow, "--root", "tests/app", "--dist", "www", "--lang", "en", "--width", "390", "--fake-port", "9100", "--site-port", "9101", "--driver", "cdp", "--out", "proof/planted"];
const run = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 700000, maxBuffer: 64 * 1024 * 1024 });
const text = (run.stdout ?? "") + (run.stderr ?? "");
console.log(text);
const reds = [...text.matchAll(/^\s+red (\S+): /gm)].map((m) => m[1]);
const right = run.status === 1 && text.includes("[" + flow + " MUTATED: " + fault.split("=")[1] + "]") && reds.includes(flow + "." + check);
console.log("PLANTED " + fault + ": exit " + run.status + ", red checks " + reds.join(", ") + (right ? "; RED FOR THE RIGHT REASON" : "; NOT PROVEN"));
process.exit(right ? 0 : 1);
