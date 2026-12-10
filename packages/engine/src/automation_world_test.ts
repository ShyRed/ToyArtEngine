/**
 * The M04 automation members (DEV-09, DEV-16, M04 §14.3), headless: `inspect` by EntityId and by
 * Stable ID (dump form plus `{ id, uid }`, null when dead), `query` by Component names (ascending,
 * TAE1001 for unknown names), `dumpWorld` (a JSON-safe `worldDump`), `assets()` (manifest entries
 * with status and ref counts), `loadLevel` by Asset ID, code Level name and Level document, `level()`
 * with the Tick holds, and `lastHotReload()` (null until a hot apply).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame, isToyArtError, ToyArtError } from "../mod.ts";
import { memoryContent, testLevel } from "./testing/memory_content.ts";

const CODE_LEVEL = defineLevel({ name: "codeYard", entities: [{ transform: {} }] });

/** A started Game on `level.start` that also knows `level.next` and the code Level "codeYard". */
async function automationGame(): Promise<HeadlessGame> {
  const content = await memoryContent([testLevel("start", 0), testLevel("next", 2)]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.start",
    levels: { codeYard: CODE_LEVEL },
  });
  await game.start();
  await game.loadAutomation();
  return game;
}

Deno.test("inspect by EntityId and Stable ID; query ascending; TAE1001 for unknown names", async () => {
  const game = await automationGame();
  try {
    const automation = await game.loadAutomation();
    const byUid = automation.inspect("player")!;
    assertEquals(byUid.uid, "player");
    assert(typeof byUid.id === "number");
    assertEquals((byUid.transform as { position: { x: number } }).position.x, 0);
    assert(byUid.characterController !== undefined);
    assertEquals(automation.inspect(byUid.id as number), byUid);
    assertEquals(automation.inspect("nobody"), null);
    assertEquals(automation.inspect(99_999), null);

    assertEquals(automation.query("transform", "characterController"), [byUid.id as number]);
    const ids = automation.query("transform");
    assertEquals(ids, [...ids].sort((a, b) => a - b));
    assert(ids.length >= 2, "ground and player");
    const error = assertThrows(() => automation.query("transfrom"), ToyArtError);
    assert(isToyArtError(error, "TAE1001"), error.message);
  } finally {
    game.stop();
  }
});

Deno.test("dumpWorld is JSON-safe; assets() lists entries with status and refs", async () => {
  const game = await automationGame();
  try {
    const dump = game.automation!.dumpWorld();
    assertEquals(dump.type, "worldDump");
    assertEquals(JSON.parse(JSON.stringify(dump)), dump);
    assertEquals(dump.level, { name: "start", id: "level.start" });

    const assets = game.automation!.assets();
    assertEquals(assets.map((entry) => entry.id), ["level.next", "level.start"]);
    const start = assets.find((entry) => entry.id === "level.start")!;
    assertEquals(start.type, "level");
    assertEquals(start.status, "ready");
    assert(start.refs >= 1, "the current Level holds a lease");
    assertEquals(assets.find((entry) => entry.id === "level.next")!.refs, 0);
  } finally {
    game.stop();
  }
});

Deno.test("loadLevel by Asset ID, code Level name and document; level() reports holds", async () => {
  const game = await automationGame();
  try {
    const automation = await game.loadAutomation();
    const loading = automation.loadLevel("level.next");
    const state = automation.level();
    assertEquals(state.phase, "loading");
    assertEquals(state.pending, "level.next");
    assertEquals(state.holds, ["level:level.next"]);
    await loading;
    assertEquals(automation.level().current, "next");
    assertEquals(automation.level().currentId, "level.next");
    assertEquals(automation.level().holds, []);

    await automation.loadLevel("codeYard");
    assertEquals(automation.level().current, "codeYard");

    await automation.loadLevel(testLevel("given", 1));
    assertEquals(automation.level().current, "given");
    assertEquals(automation.lastHotReload(), null);
  } finally {
    game.stop();
  }
});
