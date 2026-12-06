/**
 * Example "decals" (REN-16): textures projected onto the surfaces under a box. The Level's setup
 * lays a permanent trail of felt dots on the ground and one on the wall with `spawnDecal`; pressing
 * `interact` stamps a dot at the Player Character's feet that fades out after 4 s
 * ({@link stampDecal}).
 *
 * A decal Entity is visual only: it is not saved, not replicated and left out of the State Hash,
 * and headless Games keep the Entity but draw nothing. Each Quality Preset caps how many draw at
 * once (`DECAL_LIMITS`); over the cap the oldest fades first.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem } from "@toyart/engine";
import { spawnDecal } from "@toyart/engine/kit";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** The decal texture (`content/source/felt-dots.png`). */
export const DOT_TEXTURE = "texture.felt-dots";
/** How long a stamped dot stays before it fades (s). */
export const STAMP_LIFETIME_S = 4;

/** `interact` stamps a fading dot under the Player Character. */
const stampDecal = defineSystem({
  doc: "Pressing interact stamps a decal at the Player Character's feet.",
  run(world) {
    if (!world.resource("input").pressed("interact")) return;
    const player = world.findByName("player");
    if (player?.transform === undefined) return;
    const { x, z } = player.transform.position;
    spawnDecal(world, {
      texture: DOT_TEXTURE,
      position: { x, y: 0, z },
      normal: { x: 0, y: 1, z: 0 },
      size: { x: 1.2, y: 0.4, z: 1.2 },
      color: "coral",
      lifetimeS: STAMP_LIFETIME_S,
    });
  },
});

/** The example: a trail and a wall sign of decals, and stamping more. */
export const decalsExample = defineExample({
  name: "decals",
  titleKey: "examples.decals",
  doc: "Press interact to stamp a fading dot where you stand; the trail and the wall sign stay.",
  plugins: [
    definePlugin({
      name: "decalsExample",
      doc: "Decals example: interact stamps a decal.",
      systems: { stamp: stampDecal },
    }),
  ],
  level: defineLevel({
    name: "decals",
    perspective: "topDown",
    entities: [
      ground(16, 12, "cream"),
      block("wall", { x: 0, y: 1.25, z: -4 }, { x: 8, y: 2.5, z: 0.4 }, "light-wood"),
    ],
    setup(world) {
      for (let step = 0; step < 6; step++) {
        spawnDecal(world, {
          texture: DOT_TEXTURE,
          position: { x: -5 + step * 2, y: 0, z: 1 + (step % 2) * 0.6 },
          normal: { x: 0, y: 1, z: 0 },
          rotationDeg: step * 25,
          size: { x: 0.8, y: 0.4, z: 0.8 },
          color: "sky-blue",
        });
      }
      // On the wall's front face: the normal points out of the wall (+Z).
      spawnDecal(world, {
        texture: DOT_TEXTURE,
        position: { x: 0, y: 1.4, z: -3.8 },
        normal: { x: 0, y: 0, z: 1 },
        size: { x: 2, y: 0.4, z: 1.4 },
        color: "lavender",
      });
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 3 } });
    },
  }),
});
