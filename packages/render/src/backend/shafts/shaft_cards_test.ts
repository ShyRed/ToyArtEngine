/**
 * Shaft Cards (REN-34; M21 contract §6.3): one instanced additive mesh for every card, count 0
 * when the Quality draws god rays, placement at the lit spot toward the light, per-card strength.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { renderableSimulation, scene, three } from "../particles/renderable_test_kit.ts";
import { definePlugin } from "@toyart/core";
import { ShaftCard } from "../../components/shaft_card.ts";
import { ShaftCards } from "./shaft_cards.ts";
import type { InstancedMesh } from "../materials/toy_three.ts";

const UP = { x: 0, y: 1, z: 0 };
const CAMERA = { x: 0, y: 2, z: 20 };
const ORIGIN = { x: 0, y: 0, z: 0 };

function setup() {
  const sim = renderableSimulation([
    definePlugin({
      name: "shaftCardTest",
      doc: "The shaftCard Component.",
      components: [ShaftCard],
    }),
  ]);
  const target = scene();
  const cards = new ShaftCards(three, sim.world, target);
  const mesh = () => target.children.find((o) => o.name === "toyart:shaftCards") as InstancedMesh;
  return { sim, target, cards, mesh };
}

Deno.test("shaft cards: one instanced mesh for every card; additive, no depth write", () => {
  const { sim, cards, mesh } = setup();
  sim.world.spawn({ transform: { position: { x: 1, y: 0, z: 0 } }, shaftCard: {} });
  sim.world.spawn({ transform: { position: { x: -3, y: 0, z: 2 } }, shaftCard: { strength: 0.5 } });
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: ORIGIN });
  assertEquals(cards.count, 2);
  const material = mesh().material as unknown as {
    blending: number;
    depthWrite: boolean;
    fog: boolean;
  };
  assertEquals(
    material.blending,
    (three as unknown as { AdditiveBlending: number }).AdditiveBlending,
  );
  assertEquals(material.depthWrite, false);
  assertEquals(material.fog, false);
  const strengths = mesh().geometry.getAttribute("shaftStrength" as "position").array;
  assertEquals([strengths[0], strengths[1]], [1, 0.5]);
});

Deno.test("shaft cards: high and ultra draw none (god rays instead)", () => {
  const { sim, cards } = setup();
  sim.world.spawn({ transform: {}, shaftCard: {} });
  cards.update({ cards: false, toLight: UP, camera: CAMERA, origin: ORIGIN });
  assertEquals(cards.count, 0);
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: ORIGIN });
  assertEquals(cards.count, 1);
});

Deno.test("shaft cards: a card stands on its spot and extends size.y toward the light", () => {
  const { sim, cards, mesh } = setup();
  sim.world.spawn({
    transform: { position: { x: 4, y: 1, z: 0 } },
    shaftCard: { size: { x: 2, y: 8 } },
  });
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: { x: 1, y: 0, z: 0 } });
  const m = mesh().instanceMatrix.array as Float32Array;
  // Column 1 (axis · size.y) points up 8 m; column 3 is the render-space position.
  assertAlmostEquals(m[5], 8, 1e-5);
  assertAlmostEquals(m[12], 3, 1e-5);
  assertAlmostEquals(m[13], 1, 1e-5);
  // Column 0 (right · size.x) is 2 m wide.
  assertAlmostEquals(Math.hypot(m[0], m[1], m[2]), 2, 1e-5);
});

Deno.test("shaft cards: capacity grows by doubling and keeps the one material", () => {
  const { sim, cards, mesh, target } = setup();
  for (let i = 0; i < 17; i++) sim.world.spawn({ transform: {}, shaftCard: {} });
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: ORIGIN });
  const first = mesh();
  assertEquals(cards.count, 17);
  assertEquals(first.instanceMatrix.count, 32);
  for (let i = 0; i < 20; i++) sim.world.spawn({ transform: {}, shaftCard: {} });
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: ORIGIN });
  assert(mesh() !== first);
  assertStrictEquals(mesh().material, first.material);
  assertEquals(target.children.filter((o) => o.name === "toyart:shaftCards").length, 1);
  cards.dispose();
  assertEquals(target.children.length, 0);
});

Deno.test("shaft cards: the graph reads no viewport texture, so compileAsync works on WebGL2", () => {
  const { sim, cards, mesh } = setup();
  sim.world.spawn({ transform: {}, shaftCard: {} });
  cards.update({ cards: true, toLight: UP, camera: CAMERA, origin: ORIGIN });
  const seen = new Set<unknown>();
  const viewportNodes: string[] = [];
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const type = (node as { type?: unknown }).type;
    if (typeof type === "string" && type.startsWith("Viewport")) viewportNodes.push(type);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value !== null && typeof value === "object" && "isNode" in value) visit(value);
    }
  };
  visit((mesh().material as unknown as { colorNode: unknown }).colorNode);
  assertEquals(viewportNodes, []);
  assert(seen.size > 5, `the walk reached the graph (${seen.size} nodes)`);
});
