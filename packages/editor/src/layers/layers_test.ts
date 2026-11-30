/**
 * Side-scroller layer tools (M08 §15.3): depths, layer of an Entity, placement on the active layer,
 * and the hidden/locked sets sent to the renderer.
 *
 * @module
 */

import { signal } from "@preact/signals";
import { assertEquals, assertThrows } from "@std/assert";
import { defineComponent, definePlugin, type Entity, field } from "@toyart/core";
import type { EntityDocument } from "@toyart/world";
import { loadTestLevel, testLevel, testWorld } from "../save/test_world.ts";
import { LAYER_DEPTHS, layerOfDepth, placeOnLayer } from "./layer_depths.ts";
import { applyLayerVisibility, createLayerTools, entitiesOnLayers } from "./layer_tools.ts";
import { connectLayerVisibility } from "./layer_wiring.ts";

/** The render Component's schema, registered alone (no renderer in these tests). */
const ParallaxLayer = defineComponent("parallaxLayer", {
  doc: "Test copy of the render Component.",
  fields: { layer: field.integer({ default: 2, min: 0, max: 5 }) },
});

Deno.test("LAYER_DEPTHS are the side-scroller content rules' depths", () => {
  assertEquals(LAYER_DEPTHS, [4, 0, -6, -25, -80, -150, -300]);
  assertEquals(layerOfDepth(0.4), 1);
  assertEquals(layerOfDepth(-30), 3);
  assertEquals(layerOfDepth(-1000), 6);
});

Deno.test("placeOnLayer sets the depth and parallaxLayer from L2 back", () => {
  const entry = { id: "tree", transform: { position: { x: 3, y: 1, z: 0 } } } as EntityDocument;
  assertEquals(placeOnLayer(entry, 0), {
    id: "tree",
    transform: { position: { x: 3, y: 1, z: 4 } },
  } as EntityDocument);
  assertEquals((placeOnLayer(entry, 3) as Record<string, unknown>).parallaxLayer, { layer: 3 });
  assertEquals((placeOnLayer(entry, 6) as Record<string, unknown>).parallaxLayer, { layer: 5 });
  const back = placeOnLayer(placeOnLayer(entry, 4), 1) as Record<string, unknown>;
  assertEquals(back.parallaxLayer, undefined, "moving to the front removes parallaxLayer");
});

Deno.test("the active layer places new entries; lock and hide toggle per layer", () => {
  const tools = createLayerTools();
  assertEquals(tools.active.value, 1);
  tools.setActive(2);
  const placed = tools.place({ id: "bush" } as EntityDocument) as Record<string, unknown>;
  assertEquals(placed.transform, { position: { x: 0, y: 0, z: -6 } });
  tools.toggleLocked(3);
  tools.toggleHidden(4);
  tools.toggleHidden(4);
  assertEquals([...tools.locked.value], [3]);
  assertEquals([...tools.hidden.value], []);
  assertThrows(() => tools.setActive(7), RangeError);
});

Deno.test("hidden and locked layers' Entities go to the renderer seams; off clears them", () => {
  const world = testWorld([definePlugin({ name: "layerTest", components: [ParallaxLayer] })]);
  loadTestLevel(
    world,
    testLevel(world, [
      { id: "hero", transform: { position: { x: 0, y: 0, z: 0 } } },
      { id: "hills", transform: { position: { x: 0, y: 0, z: -80 } }, parallaxLayer: { layer: 4 } },
      { id: "moon", transform: { position: { x: 0, y: 0, z: -300 } }, parallaxLayer: { layer: 5 } },
    ] as unknown as EntityDocument[]),
  );
  const uids = (entities: readonly Entity[]) => entities.map((entity) => entity.uid?.value);
  assertEquals(uids(entitiesOnLayers(world, new Set([6]))), ["moon"]);
  const tools = createLayerTools();
  tools.toggleHidden(4);
  tools.toggleLocked(1);
  const calls: Record<string, readonly Entity[]> = {};
  const renderer = {
    setEditorHidden: (entities: readonly Entity[]) => void (calls.hidden = entities),
    setEditorLocked: (entities: readonly Entity[]) => void (calls.locked = entities),
  };
  applyLayerVisibility(renderer, world, tools);
  assertEquals(uids(calls.hidden), ["hills"]);
  assertEquals(uids(calls.locked), ["hero"]);
  applyLayerVisibility(renderer, world, tools, false);
  assertEquals([calls.hidden.length, calls.locked.length], [0, 0]);
});

Deno.test("the session wiring keeps hide and lock applied to spawned and moved Entities", () => {
  const world = testWorld([definePlugin({ name: "layerTest", components: [ParallaxLayer] })]);
  loadTestLevel(
    world,
    testLevel(world, [
      { id: "hero", transform: { position: { x: 0, y: 0, z: 0 } } },
      { id: "hills", transform: { position: { x: 0, y: 0, z: -80 } }, parallaxLayer: { layer: 4 } },
    ] as unknown as EntityDocument[]),
  );
  const uids = (entities: readonly Entity[]) => entities.map((entity) => entity.uid?.value);
  const calls: Record<string, readonly Entity[]> = {};
  const renderer = {
    setEditorHidden: (entities: readonly Entity[]) => void (calls.hidden = entities),
    setEditorLocked: (entities: readonly Entity[]) => void (calls.locked = entities),
  };
  const tools = createLayerTools();
  const mode = signal<"edit" | "testRun">("edit");
  const changes = signal(0);
  const sideScroller = signal(true);
  const stop = connectLayerVisibility({
    renderer,
    world,
    tools,
    mode,
    changes,
    sideScroller: () => sideScroller.value,
  });
  tools.toggleHidden(4);
  tools.toggleLocked(1);
  assertEquals([uids(calls.hidden), uids(calls.locked)], [["hills"], ["hero"]]);

  // An undo of a delete respawns the Entity under a new EntityId; a command moves one off L1.
  world.despawn(world.entities.find((entity) => entity.uid?.value === "hills")!);
  world.spawn(
    {
      uid: { value: "hills" },
      transform: { position: { x: 0, y: 0, z: -80 } },
      parallaxLayer: { layer: 4 },
    } as unknown as Parameters<typeof world.spawn>[0],
  );
  world.entities.find((entity) => entity.uid?.value === "hero")!.transform!.position.z = -80;
  changes.value++;
  assertEquals([uids(calls.hidden).sort(), uids(calls.locked)], [["hero", "hills"], []]);

  mode.value = "testRun";
  assertEquals([calls.hidden.length, calls.locked.length], [0, 0]);
  mode.value = "edit";
  assertEquals(uids(calls.hidden).sort(), ["hero", "hills"]);
  sideScroller.value = false;
  assertEquals(calls.hidden.length, 0);
  sideScroller.value = true;
  stop();
  assertEquals([calls.hidden.length, calls.locked.length], [0, 0]);
});
