/**
 * Post-processing for generated output so it can be served as a static site,
 * including GitHub Pages project sites hosted under a subpath.
 */

const urlAttributePattern = /(\s(?:href|src))="([^"]*)"/gi;

function isRelativeUrl(url: string): boolean {
  if (!url) return false;
  if (
    url.startsWith("#") ||
    url.startsWith("?") ||
    url.startsWith("//") ||
    url.startsWith("/") ||
    url.startsWith("&#x2F;") ||
    url.startsWith("&#47;")
  ) {
    return false;
  }
  return !/^[a-z][a-z0-9+.-]*:/i.test(url);
}

export function deepenRelativeUrls(html: string): string {
  return html.replace(
    urlAttributePattern,
    (match, prefix: string, url: string) => {
      if (!isRelativeUrl(url)) return match;
      return `${prefix}="../${url}"`;
    },
  );
}

/**
 * Moves `foo/bar.html` to `foo/bar/index.html` so clean URLs work on static
 * hosts, adjusting relative URLs for the extra directory level.
 */
export function toDirectoryPages(
  files: Record<string, string>,
): Record<string, string> {
  const output: Record<string, string> = {};

  for (const [path, content] of Object.entries(files)) {
    const normalized = path.replaceAll("\\", "/");
    const isIndex = normalized === "index.html" ||
      normalized.endsWith("/index.html");

    if (!normalized.endsWith(".html") || isIndex) {
      output[normalized] = content;
      continue;
    }

    const target = `${normalized.slice(0, -".html".length)}/index.html`;
    output[target] = deepenRelativeUrls(content);
  }

  return output;
}
