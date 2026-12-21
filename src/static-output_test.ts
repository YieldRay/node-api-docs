import { assertEquals } from "@std/assert";
import { deepenRelativeUrls, toDirectoryPages } from "./static-output.ts";

Deno.test("deepenRelativeUrls prefixes only relative URLs", () => {
  const html = [
    `<link rel="stylesheet" href="styles.css">`,
    `<script src="..&#x2F;app.js"></script>`,
    `<a href=".././assert/">assert</a>`,
    `<a href="#section">section</a>`,
    `<a href="https://example.com/">external</a>`,
    `<a href="mailto:test@example.com">mail</a>`,
    `<a href="/root">root</a>`,
    `<img src="data:image/png;base64,abc">`,
  ].join("\n");

  const result = deepenRelativeUrls(html);

  assertEquals(
    result,
    [
      `<link rel="stylesheet" href="../styles.css">`,
      `<script src="../..&#x2F;app.js"></script>`,
      `<a href="../.././assert/">assert</a>`,
      `<a href="#section">section</a>`,
      `<a href="https://example.com/">external</a>`,
      `<a href="mailto:test@example.com">mail</a>`,
      `<a href="/root">root</a>`,
      `<img src="data:image/png;base64,abc">`,
    ].join("\n"),
  );
});

Deno.test("toDirectoryPages moves non-index HTML pages and deepens links", () => {
  const files = {
    "index.html": `<a href="./assert/">assert</a>`,
    "assert/index.html": `<link href="../styles.css">`,
    "assert/~/assert.AssertionError.html": `<link href="../../styles.css">`,
    "styles.css": `body {}`,
  };

  const result = toDirectoryPages(files);

  assertEquals(Object.keys(result).sort(), [
    "assert/index.html",
    "assert/~/assert.AssertionError/index.html",
    "index.html",
    "styles.css",
  ]);
  assertEquals(result["index.html"], files["index.html"]);
  assertEquals(
    result["assert/~/assert.AssertionError/index.html"],
    `<link href="../../../styles.css">`,
  );
});
