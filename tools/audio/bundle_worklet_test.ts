import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { normalizeBundle, WORKLET_HEADER } from "./bundle_worklet.ts";

Deno.test("normalizeBundle uses LF, strips absolute paths and adds the header", () => {
  const raw =
    "// D:/Work/repo/packages/a.ts\r\nconst x = 1;\r\n// file:///D:/Work/repo/b.ts\r\n\r\n";
  const out = normalizeBundle(raw, "D:/Work/repo");
  assert(out.startsWith(WORKLET_HEADER));
  assert(!out.includes("\r"));
  assert(!out.includes("D:/Work"));
  assertStringIncludes(out, "// packages/a.ts\nconst x = 1;\n// b.ts\n");
  assert(out.endsWith(";\n// b.ts\n"));
});

Deno.test("normalizeBundle handles backslash roots", () => {
  const out = normalizeBundle("// D:\\Work\\repo\\x.ts\n", "D:\\Work\\repo");
  assertEquals(out, `${WORKLET_HEADER}// x.ts\n`);
});
