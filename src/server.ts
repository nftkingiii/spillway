import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { liveHeadlines } from "./headlines.ts";

const data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const handle = createApp(data, liveHeadlines());
const minerYaml = readFileSync(new URL("../spillway.yaml", import.meta.url));

const LIMIT_PER_MINUTE = Number(process.env.SPILLWAY_LIMIT_PER_MINUTE ?? 240);
const hits = new Map<string, { count: number; reset: number }>();

function allowed(ip: string): boolean {
  const now = Date.now();
  const hit = hits.get(ip);
  if (!hit || hit.reset < now) {
    if (hits.size > 10_000) hits.clear();
    hits.set(ip, { count: 1, reset: now + 60_000 });
    return true;
  }
  return ++hit.count <= LIMIT_PER_MINUTE;
}

const server = createServer(async (req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  try {
    const url = new URL(req.url ?? "/", "http://spillway");
    if (req.method !== "GET") return send(405, { error: "method_not_allowed" });
    if (url.pathname === "/health") return send(200, { status: "ok" });
    if (url.pathname === "/spillway.yaml") {
      res.writeHead(200, { "content-type": "application/yaml" });
      return res.end(minerYaml);
    }
    const ip = String(req.headers["x-real-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0]!.trim();
    if (!allowed(ip)) return send(429, { error: "rate_limited" });
    const reply = await handle(url.pathname, url.searchParams);
    send(reply.status, reply.body);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(500, { error: "internal_error" });
  }
});

const port = Number(process.env.PORT ?? 8080);
server.listen(port, process.env.HOST ?? "0.0.0.0", () => console.log(`spillway listening on ${port}`));
