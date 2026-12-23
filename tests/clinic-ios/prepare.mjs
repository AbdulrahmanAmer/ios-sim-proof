import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [from, to] = process.argv.slice(2);
const tools = path.resolve("tests/style/swarm/tools/suite/drivers");
const load = (name) => import(pathToFileURL(path.join(tools, name)).href);
const { COLLECTOR_SOURCE } = await load("webdriver.mjs");
const { AGENT_FILE, AGENT_PAGE, AGENT_PAGE_HTML, agentSource } = await load("inpage.mjs");

fs.cpSync(from, to, { recursive: true });
fs.writeFileSync(path.join(to, "suite-collector.js"), COLLECTOR_SOURCE + ";\n");
fs.writeFileSync(path.join(to, AGENT_FILE), agentSource({ port: 9102 }));
const tags = '<script src="/suite-collector.js"></script><script src="/' + AGENT_FILE + '"></script>';
const pages = fs.readdirSync(to, { recursive: true }).filter((f) => String(f).endsWith(".html"));
for (const page of pages) {
  const file = path.join(to, String(page));
  const html = fs.readFileSync(file, "utf8");
  if (!/<head[^>]*>/i.test(html)) continue;
  fs.writeFileSync(file, html.replace(/<head[^>]*>/i, (head) => head + "\n    " + tags));
}
fs.writeFileSync(path.join(to, AGENT_PAGE), AGENT_PAGE_HTML);
console.log("prepare: " + pages.length + " pages carry the agent");
