/**
 * Bench for `renderer.pick` (M08 contract §6.1: ≤ `PICK_BUDGET_MS` = 2 ms for 500 Entities on the
 * reference machine): a 25 × 20 grid of toy-sized boxes picked through the centre and an edge of a
 * three-quarter view (bounding spheres reject most candidates before any triangle test), on the
 * real three.js module. Run with `deno task bench`.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { MutableRay } from "../renderer.ts";
import { type PickCandidate, Picker } from "./pick.ts";
import { screenRayFrom } from "./screen_ray.ts";
import { box, HEIGHT, snapshotOf, three, viewAt, WIDTH } from "./test_support.ts";

const candidates: PickCandidate[] = [];
for (let row = 0; row < 20; row++) {
  for (let column = 0; column < 25; column++) {
    candidates.push({
      id: (row * 25 + column) as EntityId,
      object: box({ x: (column - 12) * 1.5, y: 0, z: (row - 10) * -1.5 }, 0.8),
      layer: "props",
    });
  }
}
const snapshot = snapshotOf(viewAt({ x: 0, y: 18, z: 24 }, { pitchDeg: 35, fovDeg: 40 }));
const picker = new Picker(three);
const ray: MutableRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
const accept = () => true;

Deno.bench("pick: 500 Entities, centre of the view", () => {
  screenRayFrom(snapshot, WIDTH / 2, HEIGHT / 2, ray);
  picker.pick(candidates, ray.origin, ray.direction, 500, accept);
});

Deno.bench("pick: 500 Entities, miss at the top edge", () => {
  screenRayFrom(snapshot, WIDTH / 2, 1, ray);
  picker.pick(candidates, ray.origin, ray.direction, 500, accept);
});
