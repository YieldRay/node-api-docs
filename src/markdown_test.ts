import { assertEquals, assertMatch, assertNotMatch } from "@std/assert";
import { hrefResolver, renderMarkdown, stripMarkdown } from "./markdown.tsx";

const anchorizer = (content: string) =>
  content.toLowerCase().replaceAll(" ", "-");

function render(md: string, titleOnly = false): string {
  return renderMarkdown(md, titleOnly, undefined, anchorizer) ?? "";
}

Deno.test("titleOnly keeps the first paragraph and closes it", () => {
  const html = render("Summary text\n\nSecond paragraph.", true);
  assertEquals(
    html,
    `<div data-color-mode="dark" data-light-theme="light" data-dark-theme="dark" class="markdown-body markdown-summary"><p>Summary text</p>\n</div>`,
  );
});

Deno.test("titleOnly removes adjacent disallowed tokens", () => {
  const html = render("![a](x.png)![b](y.png)", true);
  assertNotMatch(html, /<img/);
});

Deno.test("admonition renders titled block content", () => {
  const html = render(
    ":::note Custom Title\n\nSome **note** body.\n\n:::",
  );
  assertEquals(
    html,
    `<div data-color-mode="dark" data-light-theme="light" data-dark-theme="dark" class="markdown-body"><div class="admonition note">\n` +
      `<div class="title">Custom Title</div>\n` +
      `<p>Some <strong>note</strong> body.</p>\n` +
      `</div>\n</div>`,
  );
});

Deno.test("admonition defaults the title to the type", () => {
  const html = render(":::warning\n\nCareful!\n\n:::");
  assertMatch(html, /<div class="title">Warning<\/div>/);
  assertMatch(html, /<p>Careful!<\/p>/);
});

Deno.test("admonition leaves unclosed blocks as plain text", () => {
  const html = render(":::note\nunclosed");
  assertNotMatch(html, /class="admonition/);
  assertMatch(html, /:::note/);
});

Deno.test("fenced code block copy button escapes content and omits ids", () => {
  const html = render('```js\nconst s = "a & <b>";\n```');
  assertMatch(html, /<button type="button" class="copyButton" data-copy="/);
  assertMatch(html, /data-copy="const s = &quot;a &amp; &lt;b&gt;&quot;;/);
  assertNotMatch(html, /id="copy-button/);
});

Deno.test("stripMarkdown extracts text from tokens", () => {
  const text = stripMarkdown("# Title\n\nSome **bold** text.");
  assertMatch(text, /Title/);
  assertMatch(text, /Some bold text\./);
});

Deno.test("hrefResolver turns html pages into clean directory URLs", () => {
  const resolve = (path: string) =>
    hrefResolver.resolvePath!(
      { file: { specifier: "" } } as never,
      { file: { specifier: "" } } as never,
      () => path,
    );

  assertEquals(resolve(".././assert/index.html"), ".././assert/");
  assertEquals(resolve(".././assert/~/assert.html"), ".././assert/~/assert/");
  assertEquals(
    resolve(".././test/~/TestShard.index.html"),
    ".././test/~/TestShard.index/",
  );
});
