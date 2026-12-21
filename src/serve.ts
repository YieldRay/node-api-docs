import { fromFileUrl, join, resolve } from "@std/path";
import { sep } from "node:path";

const distDir = resolve(
  join(fromFileUrl(new URL("../", import.meta.url)), "dist"),
);
const port = Number(Deno.env.get("PORT") ?? 8000);

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function contentType(path: string): string {
  const match = /(\.[^./]+)$/.exec(path);
  return (match && mimeTypes[match[1].toLowerCase()]) ??
    "application/octet-stream";
}

async function resolveFile(candidate: string): Promise<string | null> {
  try {
    const stat = await Deno.stat(candidate);
    if (stat.isDirectory) {
      const index = join(candidate, "index.html");
      return (await Deno.stat(index)).isFile ? index : null;
    }
    return stat.isFile ? candidate : null;
  } catch {
    // Clean URLs: `/assert/~/assert` serves `assert.html`.
    try {
      const html = `${candidate}.html`;
      return (await Deno.stat(html)).isFile ? html : null;
    } catch {
      return null;
    }
  }
}

Deno.serve({ port }, async (request) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { allow: "GET, HEAD" },
    });
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  let candidate = resolve(distDir, "." + pathname);
  if (candidate !== distDir && !candidate.startsWith(distDir + sep)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const stat = await Deno.stat(candidate);
    if (stat.isDirectory && !pathname.endsWith("/")) {
      const url = new URL(request.url);
      return new Response(null, {
        status: 301,
        headers: { location: `${url.pathname}/${url.search}` },
      });
    }
  } catch {
    // Not a directory; continue resolving a file.
  }

  candidate = (await resolveFile(candidate)) ?? candidate;

  try {
    const body = await Deno.readFile(candidate);
    return new Response(request.method === "HEAD" ? null : body, {
      headers: { "content-type": contentType(candidate) },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
});

console.log(`Serving ${distDir} on http://localhost:${port}`);
