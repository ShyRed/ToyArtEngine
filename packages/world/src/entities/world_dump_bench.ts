/**
 * Bench (report only, `deno task bench`, M04 §17.5): `dumpWorld` of 300 Entities (dump purpose,
 * every field, references and -0 bookkeeping). Budget: <= 2 ms.
 *
 * @module
 */

import { createGame } from "@toyart/engine";
import { dumpWorld } from "./world_dump.ts";

const game = createGame({ headless: true });
await game.start();
const world = game.world;
let previous = world.spawn({ uid: { value: "anchor" }, transform: {} });
for (let i = 1; i < 300; i++) {
  const entity = world.spawn({
    ...(i % 2 === 0 ? { uid: { value: `e-${i}` } } : {}),
    transform: { position: { x: i, y: -0, z: i * 0.5 } },
    mesh: { shape: "box", color: "sky" },
    ...(i % 10 === 0 ? { camera: { follow: previous.id } } : {}),
  });
  previous = entity;
}

Deno.bench("dumpWorld: 300 Entities", () => {
  dumpWorld(world);
});
