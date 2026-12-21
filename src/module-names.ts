/**
 * Maps between Node module specifiers (`node:fs/promises`) and the file stems
 * used for generated declaration files (`node__fs--promises`).
 */
export function encodeModuleName(specifier: string): string {
  return specifier.replaceAll("/", "--").replaceAll(":", "__");
}

export function decodeModuleName(stem: string): string | undefined {
  if (!stem.startsWith("node__")) return undefined;
  return `node:${stem.slice("node__".length).replaceAll("--", "/")}`;
}
