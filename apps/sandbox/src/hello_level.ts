/**
 * Level "hello" (§12.4 and §13 of the M01 contract): a 20 m × 14 m felt board in the Diorama look,
 * five toy props, a lamp, the controllable toy and the three-quarter camera.
 *
 * @module
 */

import { defineLevel, tween } from "@toyart/engine";
import { BOARD_SIZE } from "./board.ts";

/** Level "hello": one 20 m × 14 m Diorama board, five props, a lamp, the toy and the camera. */
export const helloLevel = defineLevel({
  name: "hello",
  // Set on every load, so switching back from another Level restores the top-down view (M02 §11.1).
  perspective: "topDown",
  doc: "A felt board with five toy props and one controllable toy under the three-quarter camera.",
  entities: [
    {
      name: { value: "ground" },
      transform: { position: { y: -0.3 } },
      mesh: {
        shape: "roundedBox",
        size: { x: BOARD_SIZE.x, y: 0.6, z: BOARD_SIZE.z },
        cornerRadius: 0.25,
        color: "felt-grass",
        family: "felt",
        castShadow: false,
      },
    },
    {
      name: { value: "block" },
      prop: {},
      transform: { position: { x: -5, y: 0.5, z: -3 } },
      mesh: {
        shape: "roundedBox",
        size: { x: 1, y: 1, z: 1 },
        color: "light-wood",
        family: "wood",
      },
    },
    {
      name: { value: "ball" },
      prop: {},
      transform: { position: { x: 4, y: 0.6, z: -4 } },
      mesh: {
        shape: "sphere",
        size: { x: 1.2, y: 1.2, z: 1.2 },
        color: "sky-blue",
        family: "glossyPlastic",
      },
    },
    {
      name: { value: "drum" },
      prop: {},
      transform: { position: { x: 6, y: 0.75, z: 3 } },
      mesh: {
        shape: "cylinder",
        size: { x: 1, y: 1.5, z: 1 },
        color: "sunflower",
        family: "vinyl",
      },
    },
    {
      name: { value: "cone" },
      prop: {},
      transform: { position: { x: -6, y: 0.6, z: 4 } },
      mesh: { shape: "cone", size: { x: 1.2, y: 1.2, z: 1.2 }, color: "lavender", family: "clay" },
    },
    {
      name: { value: "ring" },
      prop: {},
      transform: { position: { x: 0, y: 0.2, z: -5 } },
      mesh: {
        shape: "torus",
        size: { x: 1.4, y: 0.4, z: 1.4 },
        color: "bubblegum",
        family: "vinyl",
      },
    },
    {
      name: { value: "lamp" },
      transform: { position: { x: 6, y: 2, z: 3 } },
      light: { kind: "point", intensity: 2, range: 5 },
    },
  ],
  setup(world, { random }) {
    // Idle bob on the visual offset only, phase-shifted per prop with the Level's seeded stream.
    // Level setup runs outside phases, where structural changes (tween() may add `tweens`) apply at
    // once and can change a live query's array mid-loop, so iterate a copy.
    for (const prop of [...world.query({ with: ["prop", "mesh"] }).entities]) {
      tween(world, prop, "mesh.offset.position.y", {
        to: 0.15,
        duration: 0.9,
        delay: random.range(0, 0.9),
        repeat: -1,
        yoyo: true,
      });
    }
    const ring = world.findByName("ring");
    if (ring) {
      tween(world, ring, "mesh.offset.rotationDeg.y", {
        by: 360,
        duration: 6,
        ease: "linear",
        repeat: -1,
      });
    }

    // The controllable toy (hero colors are reserved for the Player).
    const toy = world.spawn({
      name: { value: "toy" },
      player: {},
      transform: { position: { x: 0, y: 0.45, z: 0 } },
      mesh: {
        shape: "capsule",
        size: { x: 0.7, y: 0.9, z: 0.7 },
        color: "hero-primary",
        family: "vinyl",
      },
      mover: { speed: 4 },
    });
    tween(world, toy, "mesh.offset.scale.y", {
      to: 1.04,
      duration: 0.8,
      repeat: -1,
      yoyo: true,
      tag: "breathe",
    });

    // Camera: pitch 52°, FOV 22°, distance 28 m and the soft follow spring come from the Diorama preset.
    world.spawn({ name: { value: "camera" }, camera: { follow: toy.id } });
  },
});
