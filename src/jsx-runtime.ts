/**
 * Minimal JSX runtime that renders directly to HTML strings. Elements and
 * components return an `Html` value so rendered markup can be nested without
 * being escaped again.
 */
export interface Html {
  readonly __html: string;
}

// deno-lint-ignore no-explicit-any
type Component = (props: any) => Html;

const voidElements = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isHtml(value: unknown): value is Html {
  return typeof value === "object" && value !== null && "__html" in value;
}

function renderChildren(children: unknown): string {
  if (
    children === null ||
    children === undefined ||
    typeof children === "boolean"
  ) {
    return "";
  }

  if (Array.isArray(children)) {
    return children.map(renderChildren).join("");
  }

  if (isHtml(children)) return children.__html;

  return escapeHtml(String(children));
}

function renderAttributes(attributes: Record<string, unknown>): string {
  let out = "";

  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (value === true) {
      out += ` ${name}`;
      continue;
    }
    out += ` ${name}="${escapeHtml(String(value))}"`;
  }

  return out;
}

function renderElement(
  type: string | Component,
  props: Record<string, unknown>,
): Html {
  if (typeof type === "function") return type(props);

  const { children, ...attributes } = props;
  const open = `<${type}${renderAttributes(attributes)}>`;

  if (voidElements.has(type)) return { __html: open };

  return {
    __html: `${open}${renderChildren(children)}</${type}>`,
  };
}

export function jsx(
  type: string | Component,
  props: Record<string, unknown> | null,
): Html {
  return renderElement(type, props ?? {});
}

export const jsxs = jsx;
export const jsxDEV = jsx;

export function Fragment(props: { children?: unknown }): Html {
  return { __html: renderChildren(props.children) };
}

export function Raw({ html }: { html: string }): Html {
  return { __html: html };
}

export function renderToString(element: Html): string {
  return element.__html;
}

// TypeScript looks up JSX typing information in this namespace.
// deno-lint-ignore no-namespace
export namespace JSX {
  export type Element = Html;

  export interface IntrinsicElements {
    [name: string]: Record<string, unknown>;
  }
}
