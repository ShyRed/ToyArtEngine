/**
 * The demo's `?level=` (M23 contract §3.1): with `automation=1` in an automation build it opens
 * the named Level directly; otherwise the demo starts at the title as before.
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { DEMO_LEVEL_IDS, demoStart } from "./start_level.ts";
import { demoProject } from "../toyart.project.ts";

Deno.test("?level= with automation=1 opens each demo Level directly", () => {
  for (const [name, id] of Object.entries(DEMO_LEVEL_IDS)) {
    assertEquals(demoStart(`?automation=1&level=${name}&quality=low`, true), {
      level: id,
      warning: null,
    });
    assertEquals(demoStart(`?level=${id}&automation=1`, true).level, id, "the Asset ID too");
  }
});

Deno.test("?level= is ignored without automation=1 or in a build without automation", () => {
  assertEquals(demoStart("?level=shelfOne", true), { level: null, warning: null });
  assertEquals(demoStart("?level=shelfOne&automation=1", false), { level: null, warning: null });
  assertEquals(demoStart("?automation=1", true), { level: null, warning: null });
});

Deno.test("an unknown ?level= starts at the title with a warning naming the known Levels", () => {
  const start = demoStart("?automation=1&level=attic", true);
  assertEquals(start.level, null);
  assertStringIncludes(start.warning ?? "", "tabletop, shelfOne, windowsill");
});

Deno.test("the demo Levels are the Level files and the start Level is one of them", async () => {
  const files: string[] = [];
  for await (const entry of Deno.readDir(new URL("../content/levels/", import.meta.url))) {
    if (entry.name.endsWith(".level.json")) files.push(`level.${entry.name.slice(0, -11)}`);
  }
  assertEquals(Object.values(DEMO_LEVEL_IDS).sort(), files.sort());
  assertEquals(demoProject.startLevel, DEMO_LEVEL_IDS.tabletop);
});

Deno.test("main.ts skips the title and passes the Level when ?level= applies", async () => {
  const main = await Deno.readTextFile(new URL("../main.ts", import.meta.url));
  assertStringIncludes(main, "demoStart(location.search, AUTOMATION_IN_BUILD)");
  assertStringIncludes(main, "if (start.level === null) game.ui.screens.push(titleScreen);");
});
