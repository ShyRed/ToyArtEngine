/**
 * The Toy Figure glue (M21 contract §15.2), loaded through `import()` by `toy_figure_system.ts`:
 * one figure = the `toyFigure@1` Generator in the Generation Pool at the requested detail (cached
 * under `figure` in the World's session Generation Cache), the shared clips retargeted onto its hips height, and its face atlas painted
 * once per face style and cell size (cached under `bake`), stored in `toyFigureModels` for render.
 *
 * The first request of a World also registers the built-in graph `anim.toy-figure` over the mesh
 * meta `mesh.toy-figure` (reserved by the engine Plugin) and loads the Face Decal System's body,
 * so neither is in the eager bundle (M21 §2.3).
 *
 * A request for an Entity supersedes an earlier one still running (a Quality switch while
 * generating): only the newest result is stored.
 *
 * Internal module.
 *
 * @module
 */

import { type EntityId, getLogger, isToyArtError, type World } from "@toyart/core";
import {
  loadFaceExpressionSystem,
  registerBuiltInAnimation,
  retargetClip,
  TOY_FIGURE_CLIPS,
  TOY_FIGURE_GRAPH,
  TOY_FIGURE_MESH_ID,
  toyFigureMeshMeta,
} from "@toyart/animation";
import {
  type GeneratedFigure,
  type GenerationCache,
  generationPoolOf,
  sessionGenerationCacheOf,
  type ToyFigureSpec,
} from "@toyart/procgen";
import {
  decodeGeneratedFigure,
  encodeGeneratedFigure,
  faceAtlasCacheKey,
  faceAtlasCellPx,
  paintFaceAtlas,
  randomToyFigureSpec,
  toyFigure,
  toyFigureParams,
} from "@toyart/procgen/generators";
import type { ToyFigureClip, ToyFigureFaceAtlas } from "@toyart/render";
import { resolveColor } from "@toyart/style";
import { toyFigureSpecOf } from "./toy_figure_component.ts";
import { toyFigureModelsOf } from "./toy_figure_models.ts";
import { toyFigureRequestOf } from "./toy_figure_request.ts";

const log = getLogger("engine");

/** Per World: the newest request per Entity. */
interface GlueState {
  readonly latest: Map<EntityId, number>;
  next: number;
  /** `anim.toy-figure` is registered on this World. */
  animationRegistered: boolean;
}

const states = new WeakMap<World, GlueState>();

function stateOf(world: World): GlueState {
  let state = states.get(world);
  if (state === undefined) {
    state = { latest: new Map(), next: 0, animationRegistered: false };
    states.set(world, state);
  }
  return state;
}

/** The figure spec of a `toyFigure` at `detail`. */
export function figureSpecOf(
  figure: Parameters<typeof toyFigureSpecOf>[0],
  detail: number,
): ToyFigureSpec {
  const spec = toyFigureSpecOf(figure) ?? randomToyFigureSpec(figure.seed, figure.archetype);
  return { ...spec, detail };
}

/**
 * Generates the Entity's figure at `detail` and stores it in `toyFigureModels` (see the module
 * doc). Resolves when it is stored, superseded or failed (a failure is logged, never thrown).
 */
export async function generateToyFigure(
  world: World,
  entity: EntityId,
  detail: number,
): Promise<void> {
  const component = world.get(entity)?.toyFigure;
  if (component === undefined) return;
  const state = stateOf(world);
  if (!state.animationRegistered) {
    state.animationRegistered = true;
    registerToyFigureAnimation(world);
    void loadFaceExpressionSystem();
  }
  const request = ++state.next;
  state.latest.set(entity, request);
  const models = toyFigureModelsOf(world);
  models.requested.set(entity, toyFigureRequestOf(component, detail));
  models.started();
  try {
    const spec = figureSpecOf(component, detail);
    const seed = component.seed;
    // The session cache: the engine version and `game.generation.cache` (M21 §11.3).
    const cache = sessionGenerationCacheOf(world);
    const figure = await figureOf(world, cache, spec, seed);
    const faceAtlas = await faceAtlasOf(cache, spec);
    if (state.latest.get(entity) !== request || world.get(entity)?.toyFigure === undefined) return;
    state.latest.delete(entity);
    models.set(entity, {
      figure,
      clips: retargetedClips(figure.hipsHeight),
      faceAtlas,
      faceColor: faceInkOf(world, spec.colors.face),
    });
  } catch (error) {
    if (state.latest.get(entity) === request) state.latest.delete(entity);
    if (error instanceof DOMException && error.name === "AbortError") return;
    log.warn(
      isToyArtError(error) ? error : `Toy Figure ${entity} was not generated: ${String(error)}`,
    );
  } finally {
    models.finished();
  }
}

/** Registers `anim.toy-figure` over `mesh.toy-figure` (once per World, on the first request). */
export function registerToyFigureAnimation(world: World): void {
  registerBuiltInAnimation(world, [TOY_FIGURE_GRAPH], {
    [TOY_FIGURE_MESH_ID]: toyFigureMeshMeta(),
  });
}

/** The figure from the cache, or from the Generation Pool (then cached). */
async function figureOf(
  world: World,
  cache: GenerationCache,
  spec: ToyFigureSpec,
  seed: number,
): Promise<GeneratedFigure> {
  const params = toyFigureParams(spec);
  const key = `${toyFigure.name}@${toyFigure.version}:${seed}:${JSON.stringify(params)}`;
  const cached = await cache.get("figure", key);
  const decoded = cached === null ? null : decodeGeneratedFigure(cached);
  if (decoded !== null) return decoded;
  const result = await generationPoolOf(world).get().run({
    kind: "generator",
    generator: toyFigure.name,
    seed,
    params,
  });
  const figure = (result as { output: GeneratedFigure }).output;
  await cache.put("figure", key, encodeGeneratedFigure(figure));
  return figure;
}

/** The painted face atlas of the spec's face style at its detail (cached under `bake`). */
async function faceAtlasOf(
  cache: GenerationCache,
  spec: ToyFigureSpec,
): Promise<ToyFigureFaceAtlas> {
  const cellPx = faceAtlasCellPx(spec.detail);
  const key = faceAtlasCacheKey(spec.face, cellPx);
  const width = cellPx * 4;
  const height = cellPx * 2;
  let pixels = await cache.get("bake", key);
  if (pixels === null || pixels.length !== width * height * 4) {
    pixels = paintFaceAtlas(spec.face, cellPx);
    await cache.put("bake", key, pixels);
  }
  return { key, width, height, pixels };
}

/** Fallback face ink (no style, or an unknown Palette Slot). */
const FALLBACK_INK = "#2B2622";

/** The face ink as a hex: the Palette Slot resolved against the current style, once per figure. */
export function faceInkOf(world: World, slot: string): string {
  if (/^#[0-9A-Fa-f]{6}$/.test(slot)) return slot;
  if (!world.registry.resources().some((resource) => resource.name === "style")) {
    return FALLBACK_INK;
  }
  try {
    return resolveColor(world.resource("style").preset, slot);
  } catch (error) {
    if (!isToyArtError(error, "TAE4002")) throw error;
    log.warn(error);
    return FALLBACK_INK;
  }
}

/** Every shared clip retargeted onto a figure of `hipsHeight`. */
export function retargetedClips(hipsHeight: number): ToyFigureClip[] {
  return Object.entries(TOY_FIGURE_CLIPS).map(([name, clip]) => {
    const retargeted = retargetClip(clip, hipsHeight);
    return { name, durationS: retargeted.durationS, tracks: retargeted.tracks };
  });
}
