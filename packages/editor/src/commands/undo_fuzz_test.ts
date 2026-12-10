/**
 * Exact undo (E5, M08 §21.1): a seeded run of 100 random commands from every command factory,
 * then 100 undos, gives a World whose dump equals the starting dump (and the same working
 * document); redoing all of them gives the dump after the commands.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { SeededRandom, type World } from "@toyart/core";
import { dumpWorld } from "@toyart/world";
import { headlessGame } from "../editor_test_support.ts";
import { syncHierarchy } from "@toyart/core";
import { describeWorldDumpDifferences } from "@toyart/world";
import { resetWorkingDocument, workingDocument } from "../session/working_document.ts";
import { compositeCommand, type EditorCommand } from "./command.ts";
import { createCommandStack } from "./command_stack.ts";
import { reorderCommand, setLevelSettingsCommand } from "./document_commands.ts";
import {
  despawnEntitiesCommand,
  renameCommand,
  reparentCommand,
  spawnEntitiesCommand,
} from "./entity_commands.ts";
import { setComponentCommand, setFieldCommand } from "./field_commands.ts";

/** Stable IDs of the live Entities, sorted. */
function liveUids(world: World): string[] {
  return world.entities.map((entity) => entity.uid?.value).filter((uid) => uid !== undefined)
    .sort();
}

/** A random command over the current World (some may be invalid; the stack rejects those). */
function randomCommand(world: World, random: SeededRandom, step: number): EditorCommand {
  const uids = liveUids(world);
  const pick = () => uids[random.int(0, uids.length - 1)];
  const value = () => Math.round(random.range(-10, 10) * 4) / 4;
  switch (random.int(0, 9)) {
    case 0:
      return setFieldCommand(pick(), "transform", "position", {
        x: value(),
        y: value(),
        z: value(),
      });
    case 1:
      return setComponentCommand(pick(), "hidden", random.chance(0.5) ? {} : undefined);
    case 2:
      return spawnEntitiesCommand([
        { id: `spawned-${step}`, transform: { position: { x: value(), y: 0, z: value() } } },
        {
          id: `spawned-${step}-child`,
          transform: {},
          parent: { entity: `spawned-${step}`, position: { x: 0, y: 1, z: 0 } },
        },
      ]);
    case 3:
      return despawnEntitiesCommand([pick()]);
    case 4:
      return reparentCommand(pick(), random.chance(0.3) ? null : pick());
    case 5:
      return renameCommand(pick(), `name ${step}`);
    case 6: {
      const order = workingDocument(world).order;
      return reorderCommand(order[random.int(0, order.length - 1)], random.int(0, order.length));
    }
    case 7:
      return setLevelSettingsCommand({ killPlaneY: value() } as never);
    case 8:
      return compositeCommand("Two moves", [
        setFieldCommand(pick(), "transform", "position.x", value()),
        setFieldCommand(pick(), "transform", "scale.y", 1 + Math.abs(value())),
      ]);
    default:
      return random.chance(0.5)
        ? setFieldCommand("eye", "camera", "zoom", 1 + Math.abs(value()))
        : setFieldCommand("eye", "camera", "follow", pick());
  }
}

/** History label prefixes of every command factory. */
const FACTORY_LABELS = [
  "Set transform",
  "Set hidden",
  "Remove hidden",
  "Spawn ",
  "Delete ",
  "Parent ",
  "Rename ",
  "Reorder ",
  "Change Level Settings",
  "Two moves",
  "Set camera",
];

for (const seed of [8, 21, 99]) {
  Deno.test(`seed ${seed}: 100 random commands then 100 undos restore the start; redo the end`, async () => {
    const history = await fuzz(seed);
    for (const prefix of FACTORY_LABELS) {
      assertEquals(history.some((label) => label.startsWith(prefix)), true, `no "${prefix}" ran`);
    }
  });
}

/** One seeded run; returns the history labels. */
async function fuzz(seed: number): Promise<readonly string[]> {
  const game = await headlessGame();
  try {
    const world = game.world;
    const anchor = world.spawn({
      uid: { value: "anchor" },
      transform: { position: { x: 1, y: 2, z: 3 } },
      name: { value: "Anchor" },
    });
    for (let i = 0; i < 6; i++) {
      world.spawn({
        uid: { value: `prop-${i}` },
        transform: { position: { x: i, y: 0, z: -i } },
        ...(i % 2 === 0 ? { parent: { entity: anchor.id, position: { x: i, y: 0, z: 0 } } } : {}),
      });
    }
    world.spawn({ uid: { value: "eye" }, transform: {}, camera: { follow: anchor.id } });
    resetWorkingDocument(world, {
      type: "level",
      formatVersion: 5,
      id: "level.fuzz",
      name: "fuzz",
      componentVersions: {},
      entities: liveUids(world).map((id) => ({ id })),
    });
    // What the session does after each command.
    const stack = createCommandStack(world, { afterChange: () => syncHierarchy(world) });
    syncHierarchy(world);
    const documentText = () => {
      const { order, settings } = workingDocument(world);
      return JSON.stringify({ order, settings });
    };
    const start = dumpWorld(world);
    const startDocument = documentText();
    const random = new SeededRandom(seed);
    let ran = 0;
    for (let step = 0; ran < 100 && step < 1000; step++) {
      try {
        stack.run(randomCommand(world, random, step));
        ran++;
      } catch {
        // An invalid random command (missing Component, reparent loop): the stack rejected it.
      }
    }
    assertEquals(ran, 100);
    const end = dumpWorld(world);
    const endDocument = documentText();
    const history = stack.history();
    for (let i = 0; i < 100; i++) stack.undo();
    assertEquals(describeWorldDumpDifferences(start, dumpWorld(world)), []);
    assertEquals(documentText(), startDocument);
    for (let i = 0; i < 100; i++) stack.redo();
    assertEquals(describeWorldDumpDifferences(end, dumpWorld(world)), []);
    assertEquals(documentText(), endDocument);
    return history;
  } finally {
    game.stop();
  }
}
