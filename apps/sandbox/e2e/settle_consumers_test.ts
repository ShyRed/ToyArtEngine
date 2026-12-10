/**
 * The settle consumers (QA-24, M24 contract §3.5, §11.1): the visual captures, the art sheet, the
 * Look Target checks, `probe:fps` and the soak's heap reference wait through `__toyart.settle()`
 * (`settle_page.ts`), never through `generation.whenIdle()`, a fixed `waitForTimeout` or a
 * plain-page settle delay. Comments may still name the old waits; code may not.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const REPO_ROOT = new URL("../../../", import.meta.url);

/** Each consumer file and a settle call it must make. */
const CONSUMERS: readonly { readonly path: string; readonly settles: string }[] = [
  { path: "apps/sandbox/e2e/visual.e2e.ts", settles: "measureSettled(" },
  { path: "apps/sandbox/e2e/art_sheet_capture.ts", settles: "measureSettled(" },
  { path: "apps/sandbox/e2e/look_checks_page.ts", settles: "measureSettled(" },
  { path: "apps/sandbox/e2e/frame_budget.e2e.ts", settles: "measureSettled(" },
  { path: "apps/sandbox/e2e/look_page.ts", settles: "settlePage(" },
  { path: "apps/sandbox/perf/fps_probe.ts", settles: ".settle(" },
  { path: "tools/soak/page_readiness.ts", settles: ".settle(" },
  { path: "tools/soak/browser_session.ts", settles: "pageReadiness" },
];

/** The waits settle replaced. */
const FORBIDDEN = [
  /generation\.whenIdle\(/,
  /waitForTimeout\(/,
  /PLAIN_PAGE_SETTLE_MS/,
  /openWorld\.whenSettled\(/,
];

/** The file's lines without comments (line comments and doc or block comment lines). */
function codeLines(text: string): { line: number; code: string }[] {
  return text.split("\n").flatMap((raw, index) => {
    const trimmed = raw.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return [];
    const code = raw.replace(/\s\/\/.*$/, "");
    return [{ line: index + 1, code }];
  });
}

Deno.test("settle consumers wait through __toyart.settle(), not the old waits (M24 §3.5)", async () => {
  const problems: string[] = [];
  for (const consumer of CONSUMERS) {
    const text = await Deno.readTextFile(new URL(consumer.path, REPO_ROOT));
    for (const { line, code } of codeLines(text)) {
      for (const pattern of FORBIDDEN) {
        if (pattern.test(code)) problems.push(`${consumer.path}:${line}: ${code.trim()}`);
      }
    }
    assert(
      codeLines(text).some(({ code }) => code.includes(consumer.settles)),
      `${consumer.path} calls ${consumer.settles}`,
    );
  }
  assertEquals(problems, [], "waits that settle replaced");
});

Deno.test("codeLines skips comments and keeps code", () => {
  const lines = codeLines(
    [
      "/**",
      " * generation.whenIdle() in a doc comment",
      " */",
      "// waitForTimeout(500) in a line comment",
      "await settlePage(page); // not generation.whenIdle()",
    ].join("\n"),
  );
  assertEquals(lines.map((l) => [l.line, l.code.trim()]), [[5, "await settlePage(page);"]]);
});
