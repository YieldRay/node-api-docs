import { assertEquals } from "@std/assert";
import { jsx, Raw, renderToString } from "./jsx-runtime.ts";

Deno.test("jsx escapes text and attribute values", () => {
  const html = renderToString(
    jsx("div", {
      class: "a&b",
      title: `say "hi"`,
      children: `1 < 2 & 3 > 2`,
    }),
  );

  assertEquals(
    html,
    `<div class="a&amp;b" title="say &quot;hi&quot;">1 &lt; 2 &amp; 3 &gt; 2</div>`,
  );
});

Deno.test("jsx renders void elements without closing tags", () => {
  const html = renderToString(jsx("img", { src: "a.png", alt: "a" }));
  assertEquals(html, `<img src="a.png" alt="a">`);
});

Deno.test("jsx nests component output without re-escaping it", () => {
  function Child({ children }: { children?: unknown }) {
    return jsx("span", { children });
  }

  const html = renderToString(
    jsx("div", {
      children: [
        jsx(Child, { children: "text" }),
        jsx(Raw, { html: "<b>raw</b>" }),
      ],
    }),
  );

  assertEquals(html, `<div><span>text</span><b>raw</b></div>`);
});
