import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" };

const linesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : []);
const matcherOf = (pattern) => new RegExp("^" + pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");

export function redirectsOf(dir) {
  return linesOf(path.join(dir, "_redirects")).map((line) => line.trim()).filter((line) => line && !line.startsWith("#")).map((line) => {
    const [from, to, status = "302"] = line.split(/\s+/);
    return { from: matcherOf(from), to, status: Number(status) };
  });
}

export function headersOf(dir) {
  const blocks = [];
  for (const line of linesOf(path.join(dir, "_headers"))) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) blocks.push({ path: matcherOf(line.trim()), headers: [] });
    else if (blocks.length && line.includes(":")) blocks.at(-1).headers.push([line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]);
  }
  return blocks;
}

export function resolveAsset(root, redirects, route) {
  const fileFor = (wanted) => {
    const file = path.join(root, wanted);
    if (file !== root && !file.startsWith(root + path.sep)) return null;
    for (const candidate of wanted.endsWith("/") ? [path.join(file, "index.html")] : [file, file + ".html"])
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    return null;
  };
  const rule = redirects.find((one) => one.from.test(route));
  if (rule && rule.status >= 300) return { status: rule.status, location: rule.to };
  if (route.endsWith(".html") && route !== "/index.html" && fileFor(route)) return { status: 308, location: route.slice(0, -5) };
  const own = fileFor(route);
  if (own) return { status: 200, file: own };
  const target = rule && fileFor(rule.to === "/index.html" ? "/index.html" : rule.to);
  if (target && !(path.extname(route) && rule.to === "/index.html")) return { status: 200, file: target };
  return { status: 404 };
}

export function startStatic({ dir, port }) {
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, "index.html"))) throw new Error("site: no index.html in " + root);
  const redirects = redirectsOf(root), blocks = headersOf(root);
  const server = http.createServer((request, response) => {
    let route;
    try { route = decodeURIComponent(new URL(request.url, "http://x").pathname); } catch { response.writeHead(400); return response.end(); }
    const answer = resolveAsset(root, redirects, route);
    for (const block of blocks) if (block.path.test(route)) for (const [name, value] of block.headers) if (name !== "Strict-Transport-Security") response.setHeader(name, value);
    response.setHeader("cache-control", "no-store");
    if (answer.location) { response.writeHead(answer.status, { location: answer.location }); return response.end(); }
    if (!answer.file) { response.writeHead(404); return response.end("not found"); }
    response.writeHead(200, { "content-type": TYPES[path.extname(answer.file).toLowerCase()] ?? "application/octet-stream" });
    fs.createReadStream(answer.file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ port: server.address().port, origin: "http://127.0.0.1:" + server.address().port, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }) }));
  });
}
