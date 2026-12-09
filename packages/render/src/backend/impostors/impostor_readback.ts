/**
 * What an Impostor atlas stored in the Generation Cache is made of (REN-39; M21 contract §11.3):
 * the key parts of a species' look in a World (`speciesLookKeyParts`) and the pixels of a baked
 * atlas read back from the GPU (`readBackAtlas`).
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { QualitySettings } from "../../quality.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasSize } from "./impostor_atlas.ts";
import type { ImpostorLight } from "./impostor_baker.ts";
import type { ImpostorCacheKeyParts } from "./impostor_cache.ts";

/** The Recipe name of a species key `<recipe>#<seed>`. */
export function speciesRecipeName(species: string): string {
  const hash = species.lastIndexOf("#");
  return hash < 0 ? species : species.slice(0, hash);
}

/** A light colour as a 24-bit integer (a three `Color` or a number). */
function colorHex(color: Any): number {
  if (typeof color === "number") return color;
  return typeof color?.getHex === "function" ? color.getHex() : 0xffffff;
}

/** A World Resource, or undefined when the World has none. */
function resourceOf(world: World, name: string): Any {
  if (!world.registry.resources().some((entry) => entry.name === name)) return undefined;
  return (world as unknown as { resource(name: string): unknown }).resource(name);
}

/**
 * The parts that decide a species' atlas pixels now: its Recipe document, the view size, the
 * backend, the key light and the resolved style (Style Vector and Palette Slot colours).
 */
export function speciesLookKeyParts(
  world: World,
  species: string,
  settings: QualitySettings,
  backend: "webgpu" | "webgl2",
  light: ImpostorLight,
): ImpostorCacheKeyParts {
  const recipes = resourceOf(world, "recipes");
  const name = speciesRecipeName(species);
  const recipe = recipes?.has?.(name) === true ? recipes.get(name) : null;
  const style = resourceOf(world, "style");
  const vector: ArrayLike<number> = style?.vector ?? [];
  const palette: ArrayLike<number> = style?.paletteVector?.values ?? [];
  const look = new Float64Array(vector.length + palette.length);
  look.set(vector as ArrayLike<number>, 0);
  look.set(palette as ArrayLike<number>, vector.length);
  return {
    species,
    recipe,
    viewSize: settings.impostorViewSize,
    backend,
    light: {
      direction: light.direction,
      color: colorHex(light.color),
      intensity: light.intensity,
      ambient: light.ambient,
    },
    style: look,
  };
}

/** The renderer member a read-back needs. */
interface ReadBackRenderer {
  readRenderTargetPixelsAsync(
    target: Any,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<ArrayBufferView>;
}

/**
 * A copy of a baked atlas's pixels in the row order `readRenderTargetPixelsAsync` returns (an
 * upload of them samples like the target; `impostor_cache.ts`). Rejects when the renderer cannot
 * read back.
 */
export async function readBackAtlas(
  renderer: Any,
  target: Any,
  viewSize: number,
): Promise<Uint8Array> {
  const gpu = renderer as ReadBackRenderer;
  if (typeof gpu.readRenderTargetPixelsAsync !== "function") {
    throw new Error("no read-back on this renderer");
  }
  const edge = atlasSize(viewSize);
  const view = await gpu.readRenderTargetPixelsAsync(target, 0, 0, edge, edge);
  return new Uint8Array(view.buffer, view.byteOffset, edge * edge * 4).slice();
}
