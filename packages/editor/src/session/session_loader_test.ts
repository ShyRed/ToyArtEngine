/**
 * Loading Edit States (M08 §4.1, §5): the first enter loads the document and its revision,
 * concurrent enters share one load, loading another document clears history and Selection,
 * `setBase` keeps them; plus the local world seams (`allocateStableId`, dump equality).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { dumpWorld, type LevelDocument } from "@toyart/world";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { createEditorSession } from "./editor_session.ts";
import { sessionInternals } from "./editor_state.ts";
import { createSessionLoader } from "./session_loader.ts";
import { allocateStableId, describeWorldDumpDifferences, equalWorldDumps } from "./world_seams.ts";
import { signal } from "@preact/signals";
import { createTestRunControl } from "./test_run.ts";

const level = (name: string): LevelDocument => ({
  type: "level",
  formatVersion: 2,
  id: `level.${name}`,
  name,
  componentVersions: {},
  entities: [],
});

Deno.test("enter loads once with its revision; concurrent enters share the load", async () => {
  const game = await headlessGame();
  try {
    let loads = 0;
    const begun: (LevelDocument | null)[] = [];
    const base = signal<LevelDocument | null>(null);
    const loader = createSessionLoader({
      host: testHost(game),
      base,
      isEditing: () => begun.length > 0,
      testRun: createTestRunControl({
        world: game.world,
        time: game.time,
        step: () => {},
        runLevelScript: () => {},
        leaveEdit: () => {},
        enterEdit: () => {},
      }),
      load: () => {
        loads++;
        return Promise.resolve({ document: level("first"), revision: "r3" });
      },
      begin: (document) => void begun.push(document),
    });
    const seen: (string | null)[] = [];
    loader.onLoaded((document) => seen.push(document?.id ?? null));
    await Promise.all([loader.enter(), loader.enter()]);
    await loader.enter();
    assertEquals(loads, 1);
    assertEquals(base.value?.id, "level.first");
    assertEquals(loader.baseRevision.value, "r3");
    loader.setBase(level("first"), "r4");
    assertEquals(loader.baseRevision.value, "r4");
    loader.loadEditState(level("second"), null);
    assertEquals(seen, ["level.first", "level.second"]);
  } finally {
    game.stop();
  }
});

Deno.test("loading another Level through the session clears history and Selection", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "crate" }, transform: {} });
    const host = testHost(game);
    const session = createEditorSession(host);
    await session.enter();
    session.commands.run(setFieldCommand("crate", "transform", "position.x", 1));
    session.selection.set(["crate"]);
    sessionInternals(session).loader.loadEditState(level("other"), "r1");
    assertEquals(host.loaded.map((document) => document.id), ["level.other"]);
    assertEquals(session.commands.history(), []);
    assertEquals(session.selection.uids.value, []);
    assertEquals(session.base.value?.id, "level.other");
    assertEquals(session.mode.value, "edit");
  } finally {
    game.stop();
  }
});

Deno.test("allocateStableId kebab-cases, skips used and reserved ids, fits the pattern", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "toy-crate-1" }, transform: {} });
    assertEquals(allocateStableId(game.world, "toyCrate"), "toy-crate-2");
    assertEquals(
      allocateStableId(game.world, "Toy Crate", new Set(["toy-crate-2"])),
      "toy-crate-3",
    );
    const long = allocateStableId(game.world, "x".repeat(60));
    assert(long.length <= 40 && long.endsWith("-1"));
    assertEquals(allocateStableId(game.world, "!!"), "entity-1");
  } finally {
    game.stop();
  }
});

Deno.test("dump equality ignores tick and key order, not data", async () => {
  const game = await headlessGame();
  try {
    const crate = game.world.spawn({ uid: { value: "crate" }, transform: {} });
    const a = dumpWorld(game.world);
    game.step(2);
    assert(equalWorldDumps(a, dumpWorld(game.world)));
    crate.transform.position.x = 3;
    const differences = describeWorldDumpDifferences(a, dumpWorld(game.world));
    assertEquals(differences.length, 1);
    assert(differences[0].includes("crate"));
  } finally {
    game.stop();
  }
});
