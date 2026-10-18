import { fromFileUrl, join, resolve } from "@std/path";
import { sep } from "node:path";

const distDir = resolve(join(fromFileUrl(new URL("../", import.meta.url)), "dist"));
const port = Number(Deno.env.get("PORT") ?? 8000);

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

Deno.serve({ port }, async (request) => {
  const path = new URL(request.url).pathname;
  let candidate = resolve(distDir, "." + decodeURIComponent(path));

  if (candidate !== distDir && !candidate.startsWith(distDir + sep)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    if ((await Deno.stat(candidate)).isDirectory) {
      candidate = join(candidate, "index.html");
    }
    const body = await Deno.readFile(candidate);
    const ext = "." + candidate.split(".").pop();
    return new Response(body, {
      headers: { "content-type": mimeTypes[ext] ?? "application/octet-stream" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
});

console.log(`Serving ${distDir} on http://localhost:${port}`);
