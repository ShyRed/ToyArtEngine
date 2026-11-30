/**
 * A Prefab edited in isolation inside an editor session (M08 §11, §12.2): Ctrl+S saves the
 * Prefab and never writes the Level, no Draft is stored under the Level's id, and Close brings
 * back the Level's Edit State, its `level` document and its undo history.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import type { EntityDocument, LevelDocument, PrefabDocument } from "@toyart/world";
import { createCommandStack } from "../commands/command_stack.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { CONTENT_COMMANDS } from "../content_panels.ts";
import { contentStateOf, trackLevel } from "../save/content_state.ts";
import { fakeHost, fakeSession } from "../save/fake_tools.ts";
import { createMemoryDocuments } from "../save/memory_documents.ts";
import type { ContentContext } from "../save/seams.ts";
import { entityOf, loadTestLevel, testLevel, testWorld } from "../save/test_world.ts";
import { closeIsolation, editPrefab } from "./prefab_actions.tsx";

const lamp: PrefabDocument = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.lamp",
  componentVersions: { transform: 1 },
  entities: [{ id: "root", transform: { position: { x: 0, y: 0, z: 0 } } }] as EntityDocument[],
};

/** Replaces every Entity of `world` by the entries of `document` (the Edit State load). */
function reload(world: World, document: LevelDocument): void {
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  loadTestLevel(world, document);
}

/** A content context on `level.test-yard` (one crate) with a signed-in Game server. */
async function yardEditor() {
  const world = testWorld();
  const level = JSON.parse(formatDocument(testLevel(world, [
    { id: "crate-1", transform: { position: { x: 1, y: 0, z: 0 } } },
  ]))) as LevelDocument;
  loadTestLevel(world, level);
  const documents = createMemoryDocuments({
    [level.id]: formatDocument(level),
    "prefab.lamp": formatDocument(lamp),
  });
  const host = fakeHost(world, {
    net: {
      auth: { account: { id: "account-1" } },
      projectDocuments: () => documents,
      projectAssets: () => null,
    },
    loadEditState: (document) => reload(world, document),
  });
  const commands = createCommandStack(world);
  const session = { ...fakeSession(world, level), commands };
  const context: ContentContext = { host, session };
  trackLevel(context, { id: level.id, revision: (await documents.get(level.id))!.revision });
  return { world, level, documents, host, commands, context };
}

const levelText = async (documents: ReturnType<typeof createMemoryDocuments>) =>
  (await documents.get("level.test-yard"))!.text;

Deno.test({
  name: "Ctrl+S while a Prefab is isolated saves the Prefab, never the Level",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { world, level, documents, context } = await yardEditor();
    await editPrefab(context, "prefab.lamp");
    const state = contentStateOf(context);
    assert(state.isolation.value !== null);
    world.add(entityOf(world, "lamp"), "transform", { position: { x: 0, y: 2, z: 0 } });
    world.flush();

    await CONTENT_COMMANDS.find((command) => command.id === "editor.save")!.run(context);
    assertEquals(await levelText(documents), formatDocument(level), "the Level is untouched");
    const prefab = JSON.parse((await documents.get("prefab.lamp"))!.text) as PrefabDocument;
    assertEquals(prefab.entities.length, 1);

    const refused = await state.save.save();
    assertEquals(refused.kind, "failed");
    assertEquals(await levelText(documents), formatDocument(level));
    closeIsolation(context);
  },
});

Deno.test({
  name: "Close keeps the Level's undo history apart and reloads the Level document",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { world, level, host, commands, context } = await yardEditor();
    commands.run(setFieldCommand("crate-1", "transform", "position.x", 5));
    await editPrefab(context, "prefab.lamp");
    assertEquals(commands.history(), [], "isolation starts with its own history");
    commands.run(setFieldCommand("lamp", "transform", "position.y", 3));

    closeIsolation(context);
    assertEquals(host.loaded.at(-1)?.id, level.id, "the Level document is loaded again");
    assertEquals(entityOf(world, "crate-1").transform!.position.x, 5, "the Edit State is back");
    assertEquals(commands.history(), ["Set transform.position.x"]);
    assertEquals(commands.undo(), true);
    assertEquals(entityOf(world, "crate-1").transform!.position.x, 1);
    assertEquals(commands.sinceSave.value, 0);
  },
});
