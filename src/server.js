import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createAgent } from "./agent.js";

const agent = await createAgent();
const port = Number(process.env.PORT || 3210);
const host = process.env.HOST || "127.0.0.1";
const mime = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
  woff2: "font/woff2",
};
const assets = new Map(
  ["/index.html", "/app.js", "/style.css", "/hills.svg", "/mark.svg"].map(
    (f) => [f, "../public" + f],
  ),
);
for (const font of ["dm-sans", "newsreader"])
  assets.set(
    "/" + font + ".woff2",
    "../node_modules/@fontsource-variable/" +
      font +
      "/files/" +
      font +
      "-latin-wght-normal.woff2",
  );
const server = createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  res.setHeader("Cache-Control", "no-store");
  try {
    const path = req.url === "/" ? "/index.html" : req.url;
    if (req.method === "GET") {
      if (path === "/api/policies") return send(200, agent.docs);
      if (path === "/health")
        return send(200, {
          status: "ready",
          storage: process.env.DATABASE_URL ? "PostgreSQL" : "PGlite",
        });
      const file =
        assets.get(path) ||
        (/^\/icons\/[a-z0-9-]+\.svg$/.test(path)
          ? "../node_modules/lucide-static" + path
          : null);
      if (file) {
        const data = await readFile(new URL(file, import.meta.url));
        res.writeHead(200, { "Content-Type": mime[path.split(".").pop()] });
        return res.end(data);
      }
    }
    if (req.method === "POST" && path === "/api/ask") {
      if (
        req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host
      )
        return send(403, { error: "Invalid origin" });
      if (req.headers["content-type"]?.split(";")[0] !== "application/json")
        return send(415, { error: "Use JSON" });
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) return send(413, { error: "Request too large" });
      }
      let question, context;
      try {
        ({ question, context } = JSON.parse(raw));
      } catch {}
      if (
        typeof question !== "string" ||
        !question.trim() ||
        question.length > 500
      )
        return send(400, { error: "Enter 1 to 500 characters." });
      return send(
        200,
        await agent.ask(
          question,
          typeof context === "string" ? context : undefined,
        ),
      );
    }
    send(404, { error: "Not found" });
  } catch (e) {
    send(e.code === "ENOENT" ? 404 : 503, {
      error: "Service unavailable. Please try again.",
    });
  }
});
server.listen(port, host, () =>
  console.log("Relay ready at http://localhost:" + port),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    server.close();
    agent.close();
  });
