/**
 * `game.figures` (UI-24, M22 contract §15.2): portraits of Toy Figures. `portrait(entity)` renders
 * the head and shoulders of the Entity's Toy Figure once per figure spec, keeps the PNG in the
 * World's session Generation Cache (kind `portrait`) and resolves to an object URL of it.
 *
 * - An Entity without a `toyFigure` Component rejects with TAE9053.
 * - Headless Games, and renderers without the portrait capture, resolve to `""`: the dialogue box
 *   then keeps the speaker's initial in the portrait frame. A browser Game captures through
 *   `renderer.portrait` once the figures being generated are done; a failed capture, or `""`, is
 *   not kept, so a later call tries again.
 * - The key is the figure's spec as the Component states it (`spec`, else `archetype` and `seed`,
 *   which fill the random spec) plus the size, so two Entities with the same figure share one
 *   portrait; the session cache hashes it with the engine version.
 * - The same key resolves to the same object URL for the Game's lifetime; concurrent calls share
 *   one capture. Stopping the Game revokes the object URLs (`dispose`, called by the handle).
 *
 * Loaded on the first `game.figures.portrait` call (`game_figures.ts`), never eagerly.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import { type GenerationCache, sessionGenerationCacheOf } from "@toyart/procgen";
import { figureErrors } from "./figure_errors.ts";
import { type GameFiguresInternal, PORTRAIT_SIZE_PX } from "./game_figures.ts";

export { type GameFigures, PORTRAIT_SIZE_PX } from "./game_figures.ts";
/** The Generator-like version of the portrait framing; bump it when portraits look different. */
export const PORTRAIT_VERSION = 1;

/**
 * The render seam a portrait is captured through: a PNG data URL of the Entity's figure, framed on
 * its head (`portrait_view.ts` in `@toyart/render`); the browser renderer's `renderer.portrait`.
 */
export type PortraitCapture = (entity: Entity, size: number) => Promise<string>;

/** The renderer member {@link portraitCaptureOf} looks for. */
interface RendererWithPortrait {
  portrait?(entity: Entity, size: number): Promise<string>;
}

/**
 * The renderer's portrait capture, or null (headless, a test double without one). `ready` runs
 * before each capture (the browser Game waits for the figures being generated).
 */
export function portraitCaptureOf(
  renderer: unknown,
  ready: () => Promise<void> = () => Promise.resolve(),
): PortraitCapture | null {
  const capture = (renderer as RendererWithPortrait | undefined)?.portrait;
  if (typeof capture !== "function") return null;
  return async (entity, size) => {
    await ready();
    return await capture.call(renderer, entity, size);
  };
}

/** How a PNG becomes a URL (an object URL in browsers; tests pass their own). */
export type PortraitUrlFactory = (png: Uint8Array) => string;

/** How a URL from a {@link PortraitUrlFactory} is released (`URL.revokeObjectURL`). */
export type PortraitUrlRevoke = (url: string) => void;

/** `URL.createObjectURL` over a PNG Blob. */
const objectUrlOf: PortraitUrlFactory = (png) =>
  URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }));

/** Test seams of {@link createGameFigures}. */
export interface GameFiguresOptions {
  /** How a PNG becomes a URL (default: an object URL). */
  readonly urlOf?: PortraitUrlFactory;
  /** How a URL is released on dispose (default: `URL.revokeObjectURL`). */
  readonly revoke?: PortraitUrlRevoke;
  /** The cache (default: the World's session Generation Cache). */
  readonly cache?: GenerationCache;
}

/** Creates the `game.figures` of a World; `capture` null resolves every portrait to `""`. */
export function createGameFigures(
  world: World,
  capture: PortraitCapture | null,
  options: GameFiguresOptions = {},
): GameFiguresInternal {
  const urlOf = options.urlOf ?? objectUrlOf;
  const revoke = options.revoke ?? ((url: string) => URL.revokeObjectURL(url));
  const urls = new Map<string, Promise<string>>();
  let disposed = false;
  const release = (url: string) => {
    if (url !== "") revoke(url);
  };
  return {
    portrait(entity) {
      const figure = world.get(entity.id)?.toyFigure ?? entity.toyFigure;
      if (figure === undefined) {
        return Promise.reject(figureErrors.portraitWithoutFigure({ entity: entity.id }));
      }
      if (capture === null || disposed) return Promise.resolve(""); // headless, or stopped
      const key = portraitKey(figure);
      let url = urls.get(key);
      if (url === undefined) {
        const cache = options.cache ?? sessionGenerationCacheOf(world);
        url = renderPortrait(cache, capture, entity, key, urlOf);
        urls.set(key, url);
        // A failed or empty capture may be retried by a later call.
        const forget = () => urls.get(key) === url && urls.delete(key);
        url.then((value) => value === "" && forget(), forget);
      }
      return url;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      // Pending captures are revoked when they resolve; failed ones handed out nothing.
      for (const url of urls.values()) url.then(release, () => {});
      urls.clear();
    },
  };
}

/** The cache key of a figure's portrait (see the module doc). */
export function portraitKey(
  figure: NonNullable<Entity["toyFigure"]>,
  size: number = PORTRAIT_SIZE_PX,
): string {
  const source = figure.spec === undefined
    ? { archetype: figure.archetype, seed: figure.seed }
    : { spec: { ...figure.spec, detail: 0 } };
  return `portrait@${PORTRAIT_VERSION}:${size}:${JSON.stringify(source)}`;
}

/** The cached PNG, or a capture stored in the cache; then its URL. */
async function renderPortrait(
  cache: GenerationCache,
  capture: PortraitCapture,
  entity: Entity,
  key: string,
  urlOf: PortraitUrlFactory,
): Promise<string> {
  let png = await cache.get("portrait", key);
  if (png === null) {
    const dataUrl = await capture(entity, PORTRAIT_SIZE_PX);
    if (dataUrl === "") return "";
    png = pngBytesOf(dataUrl);
    await cache.put("portrait", key, png);
  }
  return urlOf(png);
}

/** The bytes of a base64 `data:image/png` URL. */
export function pngBytesOf(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const binary = atob(comma < 0 ? dataUrl : dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
