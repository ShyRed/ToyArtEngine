/**
 * The render test fixture (M04 §18.1 D1): the raw source equals the generated sandbox toy and the
 * committed Meshopt GLB equals the importer's output for it, so render tests run on real output.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { bytesEqual, sha256 } from "./content_files.ts";
import { renderFixtureBytes } from "./render_fixture.ts";
import { REPOSITORY_ROOT } from "./toys/generate_toys.ts";
import { RENDER_FIXTURE_OUTPUT, RENDER_FIXTURE_SOURCE } from "./toys/toy_specs.ts";

Deno.test("the render fixture's raw source is the generated sandbox toy", async () => {
  const fixture = await Deno.readFile(new URL(RENDER_FIXTURE_SOURCE, REPOSITORY_ROOT));
  const sandbox = await Deno.readFile(
    new URL("apps/sandbox/content/source/char-windup-toy.glb", REPOSITORY_ROOT),
  );
  assertEquals(bytesEqual(fixture, sandbox), true);
});

Deno.test("the committed Meshopt fixture equals the importer's output", async () => {
  const committed = await Deno.readFile(new URL(RENDER_FIXTURE_OUTPUT, REPOSITORY_ROOT));
  assertEquals(await sha256(committed), await sha256(await renderFixtureBytes()));
  const imported = await Deno.readFile(
    new URL("apps/sandbox/content/imported/mesh.char-windup-toy.glb", REPOSITORY_ROOT),
  );
  assertEquals(bytesEqual(committed, imported), true);
});
