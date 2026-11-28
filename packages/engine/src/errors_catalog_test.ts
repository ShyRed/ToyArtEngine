/**
 * Every error catalog: unique codes, each inside its package's range, and docs/errors.md in sync
 * (one `## <code> <title>` heading with an anchor per code, and a code for every heading).
 *
 * Needs --allow-read (docs/errors.md).
 *
 * @module
 */

import { assert, assertEquals, assertMatch } from "@std/assert";
import type { ErrorTemplate } from "@toyart/core";
import { coreErrors, isToyArtError } from "@toyart/core";
import { coreErrorTemplates } from "../../core/src/errors/core_errors.ts";
import { animationErrorTemplates } from "../../animation/src/animation_errors.ts";
import { inputErrorTemplates } from "../../input/src/input_errors.ts";
import { physicsErrorTemplates } from "../../physics/src/physics_errors.ts";
import { procgenErrorTemplates } from "../../procgen/src/procgen_errors.ts";
import { renderErrorTemplates } from "../../render/src/render_errors.ts";
import { styleErrorTemplates } from "../../style/src/style_errors.ts";
import { engineErrorTemplates } from "./engine_errors.ts";

/** Package -> its catalog and the code prefix its codes must start with. */
const CATALOGS: readonly {
  readonly pkg: string;
  readonly prefix: RegExp;
  readonly templates: Record<string, ErrorTemplate<never>>;
}[] = [
  { pkg: "core", prefix: /^TAE1[0-3]\d\d$/, templates: coreErrorTemplates },
  { pkg: "render", prefix: /^TAE2\d{3}$/, templates: renderErrorTemplates },
  { pkg: "input", prefix: /^TAE3\d{3}$/, templates: inputErrorTemplates },
  { pkg: "style", prefix: /^TAE4\d{3}$/, templates: styleErrorTemplates },
  { pkg: "animation", prefix: /^TAE5\d{3}$/, templates: animationErrorTemplates },
  { pkg: "physics", prefix: /^TAE6\d{3}$/, templates: physicsErrorTemplates },
  // ADR 0038: TAE79xx belongs to procgen (the M04 world catalog keeps 7000-7899).
  { pkg: "procgen", prefix: /^TAE79\d{2}$/, templates: procgenErrorTemplates },
  { pkg: "engine", prefix: /^TAE9\d{3}$/, templates: engineErrorTemplates },
];

const allTemplates = CATALOGS.flatMap(({ pkg, templates }) =>
  Object.entries(templates).map(([key, template]) => ({ pkg, key, template }))
);

Deno.test("error codes are unique across every catalog", () => {
  const codes = allTemplates.map(({ template }) => template.code);
  const duplicates = codes.filter((code, i) => codes.indexOf(code) !== i);
  assertEquals(duplicates, []);
});

Deno.test("every code is TAE plus 4 digits inside its package's range", () => {
  for (const { pkg, prefix, templates } of CATALOGS) {
    for (const [key, template] of Object.entries(templates)) {
      assertMatch(template.code, prefix, `${pkg}.${key}: ${template.code}`);
      assert(template.title.length > 0, `${template.code} has a title`);
      assert(template.level === "error" || template.level === "warn", template.code);
    }
  }
});

Deno.test("docs/errors.md has exactly one heading and anchor per code, and no other codes", async () => {
  const docs = await Deno.readTextFile(new URL("../../../docs/errors.md", import.meta.url));
  const headings = [...docs.matchAll(/^## (TAE\d{4}) (.+)$/gm)].map((m) => ({
    code: m[1],
    title: m[2].trim(),
  }));
  const expected = allTemplates.map(({ template }) => ({
    code: template.code,
    title: template.title,
  }));
  assertEquals(
    [...headings].sort((a, b) => a.code.localeCompare(b.code)),
    [...expected].sort((a, b) => a.code.localeCompare(b.code)),
  );
  for (const { code } of expected) {
    assert(docs.includes(`<a id="${code.toLowerCase()}"></a>`), `anchor for ${code}`);
  }
});

Deno.test("factories build ToyArtErrors whose docs link points at the anchor", () => {
  const error = coreErrors.unknownSystem({ name: "hello.mvoe", candidates: ["hello.move"] });
  assert(isToyArtError(error, "TAE1113"));
  assertEquals(error.docs, "docs/errors.md#tae1113");
});
