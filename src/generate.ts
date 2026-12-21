/**
 * Renders types/node/*.d.ts into a standalone static reference site in dist/.
 *
 * Port of denoland/docs reference_gen/node-doc.ts, using @deno/doc's
 * generateHtml() instead of the Lume-fed generateHtmlAsJSON() intermediate.
 */
import { doc, generateHtml } from "@deno/doc";
import { expandGlob } from "@std/fs";
import { basename, fromFileUrl, join } from "@std/path";
import { pathToFileURL } from "node:url";
import { decodeModuleName } from "./module-names.ts";
import {
  hrefResolver,
  renderMarkdown,
  stripMarkdown,
  writeFiles,
} from "./markdown.tsx";
import { toDirectoryPages } from "./static-output.ts";

const projectRoot = fromFileUrl(new URL("../", import.meta.url));
const typesDir = join(projectRoot, "types", "node");
const distDir = join(projectRoot, "dist");
const toUrl = (path: string) => pathToFileURL(path).href;
const toGlob = (path: string) => path.replaceAll("\\", "/");

console.log("Collecting type definition files...");
const specifiers: string[] = [];
const rewriteMap: Record<string, string> = {};

for await (const file of expandGlob(`${toGlob(typesDir)}/[!_]*.d.ts`)) {
  const url = toUrl(file.path);
  specifiers.push(url);

  const stem = basename(file.path).slice(0, -".d.ts".length);
  const moduleName = decodeModuleName(stem);
  if (moduleName) {
    rewriteMap[url] = moduleName.slice("node:".length);
  }
}

console.log(`Found ${specifiers.length} type definition files`);
console.log("Generating doc nodes...");

const nodes = await doc(specifiers);
console.log(`Generated doc nodes for ${Object.keys(nodes).length} modules`);

console.log("Generating HTML...");
const files = await generateHtml(nodes, {
  packageName: "Node",
  hrefResolver,
  rewriteMap,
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

const docsCss = await Deno.readTextFile(join(projectRoot, "src", "docs.css"));
files["page.css"] = `${files["page.css"] ?? ""}\n${docsCss}`;

/** deno_doc's standalone template hardcodes its own runtime name here. */
function denoise(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(files).map(([path, content]) => [
      path,
      content.replaceAll("<h3>Usage in Deno</h3>", "<h3>Usage</h3>"),
    ]),
  );
}

await writeFiles(distDir, toDirectoryPages(denoise(files)));
