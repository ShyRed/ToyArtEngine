/**
 * Package-level rules of `@toyart/editor` (M08 §1, §20, §22.1): E7 (no three.js and no
 * `@toyart/engine` in shipped editor sources), the TAE96xx catalog (unique codes in range, every
 * text function answers), and the B1/B2 seams (`content_exports.ts`, `CONTENT_PANELS`).
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { editorErrorTemplates } from "./src/editor_errors.ts";
import { CONTENT_COMMANDS, CONTENT_PANELS } from "./src/content_panels.ts";
import * as editor from "./mod.ts";

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
/** Tests and test support may import the engine (M04 §2 implementation note). */
const TEST_FILE = /(_test|test_support)\.tsx?$/;

async function* sources(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sources(url);
    else if (/\.tsx?$/.test(entry.name)) yield url;
  }
}

Deno.test("E7: editor sources import no three.js and no @toyart/engine", async () => {
  const problems: string[] = [];
  let files = 0;
  for await (const file of sources(new URL("./", import.meta.url))) {
    files++;
    const text = await Deno.readTextFile(file);
    for (const match of text.matchAll(SPECIFIER)) {
      const specifier = match[1];
      if (specifier === "three" || specifier.startsWith("three/")) {
        problems.push(`${file.pathname}: ${specifier}`);
      }
      if (specifier.startsWith("@toyart/engine") && !TEST_FILE.test(file.pathname)) {
        problems.push(`${file.pathname}: ${specifier}`);
      }
    }
  }
  assert(files > 30);
  assertEquals(problems, []);
});

Deno.test("the TAE96xx catalog: unique codes in range with full texts", () => {
  const templates = Object.values(editorErrorTemplates);
  const codes = templates.map((template) => template.code);
  assertEquals(new Set(codes).size, codes.length);
  assertEquals(
    codes.sort(),
    // TAE9601 and TAE9611 are raised by the engine before the editor loads (its gate catalog);
    // TAE9612 is the critical catalog (M12); TAE9613 and TAE9614 the Terrain brush and World Map (M13);
    // TAE9615 and TAE9616 the Workspace State and Workspace Layouts (M22).
    [
      ...Array.from({ length: 9 }, (_, i) => `TAE96${String(i + 2).padStart(2, "0")}`),
      "TAE9612",
      "TAE9613",
      "TAE9614",
      "TAE9615",
      "TAE9616",
    ],
  );
  for (const template of templates) {
    const params = {
      document: "level.x",
      name: "n",
      kind: "panel",
      action: "Save",
      reason: "noServer",
      path: "layouts.level",
      problem: "unknown panel",
      extension: "ext",
      layout: "level",
    } as never;
    for (const text of [template.what(params), template.why(params), template.fix(params)]) {
      assert(text.length > 10, template.code);
    }
  }
});

Deno.test("mod.ts exports the contract's entry points; the shell gets B2's panels", () => {
  assertEquals(typeof editor.startEditor, "function");
  assertEquals(typeof editor.defineEditorExtension, "function");
  assertEquals(typeof editor.inspectorModel, "function");
  assertEquals(typeof editor.setFieldCommand, "function");
  assertEquals(typeof editor.editorTestHooks, "function");
  assertEquals(
    CONTENT_PANELS.map((panel) => panel.name).sort(),
    ["assets", "layers", "levelSettings", "levels", "physics", "problems", "style"],
  );
  assert(CONTENT_COMMANDS.some((command) => command.id === "editor.save"));
});
