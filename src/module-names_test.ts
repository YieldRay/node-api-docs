import { assertEquals } from "@std/assert";
import { decodeModuleName, encodeModuleName } from "./module-names.ts";

Deno.test("encodeModuleName encodes path separators and colons", () => {
  assertEquals(encodeModuleName("node:fs"), "node__fs");
  assertEquals(encodeModuleName("node:fs/promises"), "node__fs--promises");
});

Deno.test("decodeModuleName inverts encodeModuleName", () => {
  for (
    const name of [
      "node:assert",
      "node:dns/promises",
      "node:util/types",
      "node:stream/consumers",
    ]
  ) {
    assertEquals(decodeModuleName(encodeModuleName(name)), name);
  }
});

Deno.test("decodeModuleName ignores non-node modules", () => {
  assertEquals(decodeModuleName("path--posix"), undefined);
});
