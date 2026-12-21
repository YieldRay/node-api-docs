import type { HrefResolver, ShortPath } from "@deno/doc";
import { dirname, join } from "@std/path";
import { existsSync } from "@std/fs";
import markdownit from "markdown-it";
import type { MarkdownIt, StateCore, Token } from "markdown-it";
import Prism from "./prism.ts";
import { Raw, renderToString } from "./jsx-runtime.ts";

import admonitionPlugin from "./admonition.ts";
import codeblockCopyPlugin from "./codeblock-copy.tsx";

const titleOnlyAllowedTypes = new Set([
  "inline",
  "paragraph_open",
  "paragraph_close",
  "heading_open",
  "heading_close",
  "text",
  "code_inline",
  "html_inline",
  "em_open",
  "em_close",
  "strong_open",
  "strong_close",
  "s_open",
  "s_close",
  "sup_open",
  "sup_close",
  "link_open",
  "link_close",
  "math_inline",
  "softbreak",
  "underline_open",
  "underline_close",
]);

function filterTitleTokens(tokens: Token[]): void {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];

    if (!titleOnlyAllowedTypes.has(token.type)) {
      tokens.splice(i, 1);
      continue;
    }

    if (token.children) filterTitleTokens(token.children);
  }
}

function createAnchorizePlugin(
  anchorizer: (content: string, depthLevel: number) => string,
) {
  return function anchorizePlugin(md: MarkdownIt) {
    md.core.ruler.push("anchorize", function anchorize(state: StateCore) {
      const tokens = state.tokens;

      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];

        if (token.type === "heading_open") {
          const level = parseInt(token.tag.substring(1));
          const nextToken = tokens[i + 1];

          if (nextToken && nextToken.type === "inline") {
            const content = nextToken.children
              ?.filter((t: Token) =>
                t.type === "text" || t.type === "code_inline"
              )
              .map((t: Token) => t.content)
              .join("");

            if (content) {
              const id = anchorizer(content, level);
              token.attrSet("id", id);
            }
          }
        }
      }
    });
  };
}

function createRenderer(
  anchorizer: (content: string, depthLevel: number) => string,
) {
  return markdownit({
    html: true,
    linkify: true,
    langPrefix: "highlight notranslate language-",
    highlight(content: string, lang: string) {
      if (Prism.languages[lang]) {
        return Prism.highlight(content, Prism.languages[lang], lang);
      } else {
        return "";
      }
    },
  })
    .disable("code")
    .use(admonitionPlugin)
    .use(codeblockCopyPlugin)
    .use(createAnchorizePlugin(anchorizer));
}

type Anchorizer = (content: string, depthLevel: number) => string;

const rendererCache = new WeakMap<Anchorizer, MarkdownIt>();
const noopAnchorizer: Anchorizer = () => "";

function getRenderer(anchorizer: Anchorizer): MarkdownIt {
  let renderer = rendererCache.get(anchorizer);
  if (!renderer) {
    renderer = createRenderer(anchorizer);
    rendererCache.set(anchorizer, renderer);
  }
  return renderer;
}

export function renderMarkdown(
  md: string,
  titleOnly: boolean,
  _filePath: ShortPath | undefined,
  anchorizer: Anchorizer,
): string | undefined {
  const renderer = getRenderer(anchorizer);

  if (titleOnly) {
    const tokens = renderer.parse(md, {});
    filterTitleTokens(tokens);

    const paragraphEnd = tokens.findIndex((token: Token) =>
      token.type === "paragraph_close"
    );
    if (paragraphEnd !== -1) tokens.splice(paragraphEnd + 1);

    if (
      tokens.length === 0 ||
      (tokens.length === 1 && tokens[0].type === "paragraph_open")
    ) {
      return undefined;
    }

    const html = renderer.renderer.render(tokens, renderer.options, {});
    return renderToString(
      <div
        data-color-mode="dark"
        data-light-theme="light"
        data-dark-theme="dark"
        class="markdown-body markdown-summary"
      >
        <Raw html={html} />
      </div>,
    );
  }

  const html = renderer.render(md);
  return renderToString(
    <div
      data-color-mode="dark"
      data-light-theme="light"
      data-dark-theme="dark"
      class="markdown-body"
    >
      <Raw html={html} />
    </div>,
  );
}

function strip(tokens: Token[]): string {
  let out = "";

  for (const token of tokens) {
    if (token.type === "text" || token.type === "code_inline") {
      out += token.content;
    } else if (token.type === "fence") {
      out += token.content + "\n";
    } else if (token.type === "softbreak") {
      out += "\n";
    } else if (
      token.type === "heading_close" || token.type === "paragraph_close"
    ) {
      out += "\n\n";
    } else if (token.children && token.children.length) {
      out += strip(token.children);
    }
  }

  return out;
}

export function stripMarkdown(md: string): string {
  const renderer = getRenderer(noopAnchorizer);
  const tokens = renderer.parse(md, {});
  return strip(tokens);
}

export const hrefResolver: HrefResolver = {
  resolvePath(_current, _target, defaultResolve) {
    let path = defaultResolve();

    if (path === "index.html" || path.endsWith("/index.html")) {
      path = path.slice(0, -"index.html".length);
    } else if (path.endsWith(".html")) {
      path = `${path.slice(0, -".html".length)}/`;
    }

    return path;
  },
};

export async function writeFiles(root: string, files: Record<string, string>) {
  if (existsSync(root)) await Deno.remove(root, { recursive: true });

  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      const joined = join(root, path);
      await Deno.mkdir(dirname(joined), { recursive: true });
      await Deno.writeTextFile(joined, content);
    }),
  );

  console.log(`Written ${Object.keys(files).length} files to ${root}`);
}
