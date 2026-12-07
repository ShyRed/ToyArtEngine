/**
 * Every file the procedural toy generator writes (M04 §11.6), as `TOY_SPECS`: raw GLB sources
 * (the importer compresses them), the Draco crate with its sidecar, the felt-dots PNGs and the raw
 * source of the render test fixture. Paths are relative to the repository root.
 *
 * @module
 */

import type { RgbaImage } from "../../visual/rgba_image.ts";
import { feltRugModel, toyCrateModel } from "./prop_models.ts";
import type { ToyModel } from "./toy_document.ts";
import { feltDotsImage } from "./toy_textures.ts";
import { windupMouseModel } from "./windup_mouse_model.ts";
import { windupToyModel } from "./windup_toy_model.ts";

/** A generated GLB. */
export interface MeshToySpec {
  readonly kind: "mesh";
  /** Output path relative to the repository root. */
  readonly output: string;
  readonly model: () => ToyModel;
  /** Draco-compress the file (KHR_draco_mesh_compression, edgebreaker). */
  readonly draco?: boolean;
  /** Sidecar the generator writes next to the file (Asset ID and import settings, §10.2a). */
  readonly sidecar?: { readonly asset: string; readonly import?: Readonly<Record<string, string>> };
}

/** A generated PNG. */
export interface ImageToySpec {
  readonly kind: "png";
  readonly output: string;
  readonly image: () => RgbaImage;
}

/** One generated file. */
export type ToySpec = MeshToySpec | ImageToySpec;

/** Source folder of the sandbox content. */
const SANDBOX = "apps/sandbox/content/source";
/** Source folder of the demo content. */
const DEMO = "apps/demo/content/source";
/** Source folder of the examples content. */
const EXAMPLES = "apps/examples/content/source";

/** Raw source of the render test fixture (the sandbox toy, byte-identical). */
export const RENDER_FIXTURE_SOURCE = "packages/render/testdata/char-windup-toy.glb";
/** The render test fixture: the importer's output for {@link RENDER_FIXTURE_SOURCE}. */
export const RENDER_FIXTURE_OUTPUT = "packages/render/testdata/char-windup-toy.meshopt.glb";

/** Every generated file, in a fixed order. */
export const TOY_SPECS: readonly ToySpec[] = [
  {
    kind: "mesh",
    output: `${SANDBOX}/char-windup-toy.glb`,
    model: () => windupToyModel("char-windup-toy", false),
  },
  {
    kind: "mesh",
    output: `${SANDBOX}/prop-toy-crate.glb`,
    model: () => toyCrateModel("prop-toy-crate"),
  },
  { kind: "mesh", output: `${SANDBOX}/prop-felt-rug.glb`, model: feltRugModel },
  {
    kind: "mesh",
    output: `${SANDBOX}/prop-draco-crate.glb`,
    model: () => toyCrateModel("prop-draco-crate"),
    draco: true,
    sidecar: { asset: "mesh.prop-draco-crate", import: { compression: "keep" } },
  },
  { kind: "png", output: `${SANDBOX}/felt-dots.png`, image: () => feltDotsImage(256) },
  { kind: "png", output: `${EXAMPLES}/felt-dots.png`, image: () => feltDotsImage(256) },
  {
    kind: "mesh",
    output: `${DEMO}/char-windup-player.glb`,
    model: () => windupToyModel("char-windup-player", true),
  },
  { kind: "mesh", output: `${DEMO}/char-windup-mouse.glb`, model: windupMouseModel },
  {
    kind: "mesh",
    output: RENDER_FIXTURE_SOURCE,
    model: () => windupToyModel("char-windup-toy", false),
  },
];
