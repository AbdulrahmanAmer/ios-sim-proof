import { spawnSync } from "node:child_process";

const [lang, width] = process.argv.slice(2);
const FAKE = 9100, SITE = 9101, AGENT = 9102;
const open = [process.execPath, "tests/webkit/open.mjs", "http://127.0.0.1:" + SITE + "/suite-agent.html", width];
const run = spawnSync(process.execPath, [
  "tests/style/swarm/tools/suite/run.mjs",
  "--app", "tests/style/swarm/tools/apps/aleef-user-app.suite.json",
  "--tier", "T0", "--root", "tests/app", "--dist", "www", "--lang", lang, "--width", width,
  "--fake-port", String(FAKE), "--site-port", String(SITE), "--limit-min", "40",
  "--tag-lane", ["webkit", lang, width].join("-"),
  "--driver", "inpage", "--wd-caps", JSON.stringify({ port: AGENT, helloMs: 90000, start: [open, open] }),
  "--out", "proof/webkit-" + lang + "-" + width,
], { stdio: "inherit", timeout: 44 * 60000, env: { ...process.env, SUITE_AGENT_URL: "http://127.0.0.1:" + AGENT + "/suite-agent.js" } });
process.exit(run.status ?? 3);
