/**
 * The examples stay small (M16 contract §21): every example file in `src/examples/` is under 300
 * lines, has a headless `<name>_test.ts` next to it, and is listed in `EXAMPLES` under its file
 * name (kebab-case name, snake_case file). Every title key is in the English String Table.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { EXAMPLES } from "./src/examples_list.ts";

/** The longest an example file may be. */
export const MAX_EXAMPLE_LINES = 300;

const examplesDir = new URL("./src/examples/", import.meta.url);

/** The example modules (not tests) in `src/examples/`, sorted. */
function exampleFiles(): string[] {
  return [...Deno.readDirSync(examplesDir)]
    .filter((entry) =>
      entry.isFile && entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")
    )
    .map((entry) => entry.name)
    .sort();
}

Deno.test("every example file is under 300 lines and has a headless test", () => {
  const files = exampleFiles();
  assert(files.length >= 14, `found ${files.length} examples`);
  for (const file of files) {
    const lines = Deno.readTextFileSync(new URL(file, examplesDir)).split("\n").length;
    assert(lines < MAX_EXAMPLE_LINES, `${file} has ${lines} lines (limit ${MAX_EXAMPLE_LINES})`);
    const test = file.replace(/\.ts$/, "_test.ts");
    assert(Deno.statSync(new URL(test, examplesDir)).isFile, `${file} needs ${test}`);
  }
});

Deno.test("EXAMPLES lists every example file once, under its file name", () => {
  const fromFiles = exampleFiles().map((file) => file.replace(/\.ts$/, "").replaceAll("_", "-"));
  assertEquals(EXAMPLES.map((example) => example.name).sort(), fromFiles);
});

Deno.test("every example title is in the English String Table", () => {
  const table = JSON.parse(
    Deno.readTextFileSync(new URL("./content/strings/en.strings.json", import.meta.url)),
  ) as { strings: Record<string, string> };
  for (const example of EXAMPLES) {
    assert(Object.hasOwn(table.strings, example.titleKey), `${example.name}: ${example.titleKey}`);
  }
  assert(Object.hasOwn(table.strings, "game.title"), "the main menu reads game.title");
});
