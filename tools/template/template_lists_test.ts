/**
 * The hand-written lists of templates stay equal to the template folders: `TEMPLATE_SHORT_NAMES`
 * (what `template:smoke --template` accepts), the CI `template` job matrix in
 * `.github/workflows/ci.yml` and the root `deno.json` `exclude` entries that re-include each
 * template client for lint and fmt. A new starter missing from any of them would never be smoked,
 * run in CI or linted, while every other check stays green.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { TEMPLATE_SHORT_NAMES } from "./template_smoke_arguments.ts";

const ROOT = new URL("../../", import.meta.url);
const CONTENT = new URL("templates/content/", ROOT);

/** The `shortName` of every `templates/content/<folder>/.template.config/template.json`, sorted. */
function templateShortNames(): string[] {
  const names: string[] = [];
  for (const entry of Deno.readDirSync(CONTENT)) {
    if (!entry.isDirectory) continue;
    let text: string;
    try {
      text = Deno.readTextFileSync(
        new URL(`${entry.name}/.template.config/template.json`, CONTENT),
      );
    } catch {
      continue;
    }
    const shortName = JSON.parse(text).shortName;
    assertEquals(shortName, entry.name, "a template's shortName is its folder name");
    names.push(shortName);
  }
  return names.sort();
}

Deno.test("TEMPLATE_SHORT_NAMES lists every template in the package", () => {
  const names = templateShortNames();
  assert(names.length >= 4);
  assertEquals([...TEMPLATE_SHORT_NAMES].sort(), names);
});

Deno.test("the CI template job runs every template", () => {
  const workflow = Deno.readTextFileSync(new URL(".github/workflows/ci.yml", ROOT));
  const job = workflow.indexOf("\n  template:\n");
  assert(job >= 0, "ci.yml has a template job");
  const matrix = /\n\s+template:\s*\[([^\]]*)\]/.exec(workflow.slice(job + 1));
  assert(matrix !== null, "the template job has a matrix of templates");
  const listed = matrix[1].split(",").map((name) => name.trim()).filter((name) => name !== "");
  assertEquals([...listed].sort(), templateShortNames());
  assertEquals(listed, [...TEMPLATE_SHORT_NAMES], "the matrix keeps the order of --template");
});

Deno.test("the root deno.json re-includes every template client for lint and fmt", () => {
  const config = JSON.parse(Deno.readTextFileSync(new URL("deno.json", ROOT)));
  const excluded: string[] = config.exclude;
  for (const name of templateShortNames()) {
    assert(
      excluded.includes(`!templates/content/${name}/client/`),
      `deno.json "exclude" lacks "!templates/content/${name}/client/"`,
    );
  }
});
