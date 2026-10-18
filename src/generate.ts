/**
 * Renders types/node/*.d.ts into a standalone static reference site in dist/.
 *
 * Port of denoland/docs reference_gen/node-doc.ts, using @deno/doc's
 * generateHtml() instead of the Lume-fed generateHtmlAsJSON() intermediate.
 */
import { doc, generateHtml } from "@deno/doc";
import { expandGlob, existsSync } from "@std/fs";
import { fromFileUrl, join } from "@std/path";
import { pathToFileURL } from "node:url";
import {
  renderMarkdown,
  stripMarkdown,
  writeFiles,
} from "./markdown.ts";
import { EnhancedGenerationCache } from "./cache.ts";
import symbolRedirectMap from "../data/symbol-map.json" with { type: "json" };
import defaultSymbolMap from "../data/default-map.json" with { type: "json" };
import rewriteMap from "../data/rewrite-map.json" with { type: "json" };

const projectRoot = fromFileUrl(new URL("../", import.meta.url));
const typesDir = join(projectRoot, "types", "node");
const distDir = join(projectRoot, "dist");
const toUrl = (path: string) => pathToFileURL(path).href;
const toGlob = (path: string) => path.replaceAll("\\", "/");

const force = Deno.args.includes("--force");
const cache = new EnhancedGenerationCache(join(projectRoot, ".gen-cache.json"));

if (!force && existsSync(join(distDir, "index.html"))) {
  if (!(await cache.shouldRegenerate(typesDir))) {
    console.log("✅ Documentation is up to date (use --force to regenerate)");
    Deno.exit(0);
  }
}

console.log("Collecting type definition files...");
const specifiers: string[] = [];
for await (const file of expandGlob(`${toGlob(typesDir)}/[!_]*.d.ts`)) {
  specifiers.push(toUrl(file.path));
}

console.log(`Found ${specifiers.length} type definition files`);
console.log("Generating doc nodes...");

const nodes = await doc(specifiers);
console.log(`Generated doc nodes for ${Object.keys(nodes).length} modules`);

console.log("Generating HTML...");
const files = await generateHtml(nodes, {
  packageName: "Node",
  symbolRedirectMap,
  defaultSymbolMap,
  rewriteMap: moduleNames(),
  usageComposer: {
    singleMode: true,
    compose(currentResolve, usageToMd) {
      if ("file" in currentResolve) {
        return new Map([[
          { name: "" },
          usageToMd(`node:${currentResolve.file.path}`, undefined),
        ]]);
      }
      return new Map();
    },
  },
  markdownRenderer: renderMarkdown,
  markdownStripper: stripMarkdown,
});

function moduleNames(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, relative] of Object.entries(rewriteMap)) {
    out[toUrl(join(projectRoot, relative.slice(2)))] = name;
  }
  return out;
}

/** deno_doc's standalone template hardcodes its own runtime name here. */
function denoise(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(files).map(([path, content]) => [
      path,
      content.replaceAll("<h3>Usage in Deno</h3>", "<h3>Usage</h3>"),
    ]),
  );
}

await writeFiles(distDir, denoise(files));
