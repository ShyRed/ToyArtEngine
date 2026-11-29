/**
 * Static props of the sandbox (M04 §11.6): the beveled toy crate (also the Draco test source) and
 * the felt rug. Pivots stand on the floor (y = 0); both carry UVs.
 *
 * @module
 */

import type { ToyModel } from "./toy_document.ts";
import { addRoundedBox, createPart } from "./toy_geometry.ts";

/** The 0.8 × 0.6 × 0.6 m beveled crate, material `wood_crate` (`light-wood`). */
export function toyCrateModel(name: string): ToyModel {
  const part = createPart();
  addRoundedBox(part, { size: [0.8, 0.6, 0.6], center: [0, 0.3, 0], radius: 0.04 });
  return {
    name,
    primitives: [{ material: { name: "wood_crate", family: "wood", color: "light-wood" }, part }],
  };
}

/** The 3 × 0.02 × 2 m felt rug, material `felt_rug` (`cream`, tinted by its felt texture). */
export function feltRugModel(): ToyModel {
  const part = createPart();
  addRoundedBox(part, {
    size: [3, 0.02, 2],
    center: [0, 0.01, 0],
    radius: 0.008,
    flatSegments: 4,
  });
  return {
    name: "prop-felt-rug",
    primitives: [{ material: { name: "felt_rug", family: "felt", color: "cream" }, part }],
  };
}
