/**
 * Generator `toyPrimitive@2` (PROC-05; M11 contract §8; version 2 adds Mesh Detail, M21 §10): one
 * toy-like primitive (rounded box, cylinder, pill, blob or lathed spinning-top shape) sized by a
 * box.
 *
 * @module
 */

import { field } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { lathe } from "../mesh/primitives/lathe.ts";
import { pill } from "../mesh/primitives/pill.ts";
import { roundedBox } from "../mesh/primitives/rounded_box.ts";
import { applyToyShading } from "../mesh/shading.ts";

/** The unit lathe profile (radius, height) of the `lathe` shape: a toy spinning top. */
const LATHE_PROFILE = [
  { x: 0, y: 0 },
  { x: 0.12, y: 0 },
  { x: 0.5, y: 0.38 },
  { x: 0.46, y: 0.55 },
  { x: 0.22, y: 0.72 },
  { x: 0.12, y: 0.78 },
  { x: 0.12, y: 1 },
  { x: 0, y: 1 },
] as const;

/**
 * `toyPrimitive@2`. Params (default, range): `shape` roundedBox/cylinder/pill/blob/lathe
 * (roundedBox), `size` vec3 m ({x:1,y:1,z:1}; the bounding box, every axis > 0, else TAE7910),
 * `bevel` m 0..0.5 (0.08), `noise` 0..0.4 (0.1; blob only), `slot` (tomato), `family` (vinyl).
 * Pivot bottom-center, one part, sway 0.
 */
export const toyPrimitive = defineGenerator({
  name: "toyPrimitive",
  version: 2,
  doc: "One toy primitive (rounded box, cylinder, pill, blob, lathe) fitting a size box.",
  output: "mesh",
  params: {
    shape: field.enum(["roundedBox", "cylinder", "pill", "blob", "lathe"], {
      default: "roundedBox",
      doc: "Primitive shape.",
    }),
    size: field.vec3({ default: { x: 1, y: 1, z: 1 }, unit: "m", doc: "Bounding box size." }),
    bevel: field.number({ default: 0.08, min: 0, max: 0.5, unit: "m", doc: "Edge radius." }),
    noise: field.number({ default: 0.1, min: 0, max: 0.4, doc: "Blob displacement." }),
    slot: field.string({ default: "tomato", doc: "Palette Slot." }),
    family: field.string({ default: "vinyl", doc: "Material Family." }),
  },
  run(seed, params): GeneratedMesh {
    const { size, slot, family } = params;
    let mesh: MeshData;
    switch (params.shape) {
      case "roundedBox":
        mesh = roundedBox({ slot, family, size, radius: params.bevel });
        break;
      case "cylinder":
        mesh = transformMesh(
          bevelledCylinder({
            slot,
            family,
            radius: size.x / 2,
            height: size.y,
            bevel: params.bevel,
          }),
          { scale: { x: 1, y: 1, z: size.z / size.x } },
        );
        break;
      case "pill": {
        const radius = Math.min(size.x, size.z) / 2;
        mesh = transformMesh(pill({ slot, family, radius, length: size.y }), {
          scale: { x: size.x / (2 * radius), y: 1, z: size.z / (2 * radius) },
        });
        break;
      }
      case "blob":
        mesh = blob({ slot, family, radius: 0.5, noise: params.noise, seed, stretch: size });
        break;
      case "lathe":
        mesh = transformMesh(lathe({ slot, family, profile: LATHE_PROFILE, segments: 16 }), {
          scale: { x: size.x, y: size.y, z: size.z },
        });
        break;
    }
    return finishMesh([applyToyShading(mesh)], [], { seed });
  },
});
