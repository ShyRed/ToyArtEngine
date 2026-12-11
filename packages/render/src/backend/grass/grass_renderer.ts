/**
 * The Grass Field renderer of one backend (REN-38; M21 contract §12.2): each Frame it plans the
 * tiles of every field around the camera (`planGrassTiles`), leaves the tiles outside the camera's
 * view frustum out (`cullGrassTiles`, M23 §6.6), writes each field's tile records and instance
 * counts, uploads the nearest Grass Benders and the render clock, and reports
 * `renderer.grass.stats`. Sources (authored and Open World fields) come from
 * `grass_field_sources.ts`; GPU resources per field from `grass_field_draw.ts`.
 *
 * Allocation-free per Frame while no field is added, removed or rebuilt (I7).
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GrassStats } from "../../grass/grass_types.ts";
import type { QualitySettings } from "../../quality.ts";
import type { CameraPhysics } from "../../render_plugin.ts";
import { ColorResolver, type ColorSource } from "../color_resolver.ts";
import { GrassBenders } from "./grass_benders.ts";
import { GrassFieldDraw } from "./grass_field_draw.ts";
import { GrassMaterials } from "./grass_materials.ts";
import type { GrassFieldSource } from "./grass_field_source.ts";
import { GrassFieldSources } from "./grass_field_sources.ts";
import {
  type Any,
  createGrassSharedUniforms,
  type GrassSharedUniforms,
  uploadGrassBenders,
} from "./grass_material.ts";
import { cullGrassTiles, GrassTileHeights, updateGrassTileHeights } from "./grass_tile_culling.ts";
import { writeGrassTileRecords } from "./grass_tile_records.ts";
import {
  type GrassFieldTiles,
  type GrassQuality,
  GrassTilePlan,
  planGrassTiles,
} from "./grass_tiles.ts";

/** Most tiles planned per Frame over every field. */
const PLAN_CAPACITY = 2048;

/** `renderer.grass.stats` as the renderer writes it. */
type MutableGrassStats = {
  -readonly [K in keyof GrassStats]: GrassStats[K];
};

/** A field's draw, the colour it is tinted with and its tiles' ground height ranges. */
interface FieldEntry {
  readonly draw: GrassFieldDraw;
  color: ColorSource;
  readonly heights: GrassTileHeights;
}

/** The Grass Fields of one backend (see the module doc). */
export class GrassRenderer {
  readonly stats: MutableGrassStats = { blades: 0, cards: 0, tiles: 0, benders: 0 };
  readonly #three: Any;
  readonly #scene: Any;
  readonly #world: World;
  readonly #sources: GrassFieldSources;
  readonly #benders: GrassBenders;
  readonly #shared: GrassSharedUniforms;
  readonly #materials: GrassMaterials;
  readonly #plan = new GrassTilePlan(PLAN_CAPACITY);
  readonly #colors = new ColorResolver();
  readonly #entries = new Map<GrassFieldSource, FieldEntry>();
  /** Parallel to the sources' list. */
  readonly #fieldEntries: FieldEntry[] = [];
  readonly #tiles: GrassFieldTiles[] = [];
  #sourcesVersion = -1;
  #quality: GrassQuality;
  readonly #view = { x: 0, y: 0, z: 0 };

  constructor(
    three: Any,
    scene: Any,
    world: World,
    quality: GrassQuality,
    physics?: CameraPhysics,
  ) {
    this.#three = three;
    this.#scene = scene;
    this.#world = world;
    this.#quality = quality;
    this.#sources = new GrassFieldSources(world, physics);
    this.#benders = new GrassBenders(world);
    this.#shared = createGrassSharedUniforms(three);
    this.#materials = new GrassMaterials(three, this.#shared, scene);
  }

  /** Subscribes to fields and benders. */
  start(): void {
    this.#sources.start();
    this.#benders.start();
  }

  /**
   * The Level warm-up's hidden Frames (M21 §9.1 step 5): the warm-up draws compile both grass
   * pipelines, whether or not a field is in range.
   */
  setWarmUp(warmUp: boolean): void {
    this.#materials.setWarmUp(warmUp);
  }

  /** The materials every field draws through (tests). */
  get materials(): GrassMaterials {
    return this.#materials;
  }

  /** A Quality switch: the next plan uses its budget and ranges (no graph changes). */
  applyQuality(settings: QualitySettings): void {
    this.#quality = settings;
  }

  /**
   * One Frame seen from `camera` (render space) at render clock `nowS`. Without a camera nothing
   * is planned and every field draws nothing. With `frustumPlanes` (five render-space planes,
   * `writeFrustumPlanes`) the tiles outside them are not drawn; the plan is the same either way.
   */
  frame(
    camera: { readonly x: number; readonly y: number; readonly z: number } | null,
    nowS: number,
    frustumPlanes: Float64Array | null = null,
  ): void {
    this.#sources.update();
    if (this.#sources.version !== this.#sourcesVersion) this.#syncDraws();
    const origin = this.#world.resource("floatingOrigin").position;
    const stats = this.stats;
    if (camera === null) {
      for (let i = 0; i < this.#fieldEntries.length; i++) {
        this.#fieldEntries[i].draw.update(origin, 0, 0);
      }
      stats.blades =
        stats.cards =
        stats.tiles =
        stats.benders =
          0;
      return;
    }
    const view = this.#view;
    view.x = camera.x + origin.x;
    view.y = camera.y + origin.y;
    view.z = camera.z + origin.z;
    const plan = planGrassTiles(this.#tiles, view, this.#quality, this.#plan);
    const style = this.#world.resource("style");
    for (let i = 0; i < this.#fieldEntries.length; i++) {
      const entry = this.#fieldEntries[i];
      const draw = entry.draw;
      const tiles = this.#tiles[i];
      if (frustumPlanes !== null) {
        const source = draw.source;
        updateGrassTileHeights(entry.heights, tiles, source);
        cullGrassTiles(plan, i, tiles, entry.heights, source, frustumPlanes, origin);
      }
      const blades = writeGrassTileRecords(plan, i, tiles, "blades", draw.tileData);
      const cards = writeGrassTileRecords(plan, i, tiles, "cards", draw.tileData);
      if (entry.color.ref !== draw.source.params.colorSlot) {
        entry.color = this.#colors.source(draw.source.params.colorSlot);
      }
      this.#colors.writeLinear(
        entry.color,
        style,
        style.paletteVector.values,
        draw.values.color,
      );
      draw.update(origin, blades, cards);
    }
    stats.benders = this.#benders.update(view, origin);
    uploadGrassBenders(this.#shared, this.#benders.packed);
    this.#shared.time.value = nowS;
    stats.blades = plan.drawnBlades;
    stats.cards = plan.drawnCards;
    stats.tiles = plan.count;
  }

  /**
   * A deterministic capture's settle step (M21 §16): every field's ground heights final before
   * the capture's Frame plans and uploads them.
   */
  settleHeights(): void {
    this.#sources.settleHeights();
  }

  /**
   * The `grass-heights` Work Queue's `pending()` (M24 §3.4): ground height rows not filled yet
   * over every Grass Field; {@link settleHeights} fills them all. Allocation-free.
   */
  get pendingHeightRows(): number {
    return this.#sources.pendingHeightRows;
  }

  /** Height rows filled since creation (the queue's `completed()`). */
  get completedHeightRows(): number {
    return this.#sources.completedHeightRows;
  }

  /** Removes every draw and stops listening. */
  dispose(): void {
    for (const entry of this.#entries.values()) entry.draw.dispose();
    this.#entries.clear();
    this.#fieldEntries.length = 0;
    this.#tiles.length = 0;
    this.#sources.dispose();
    this.#benders.dispose();
    this.#materials.dispose();
  }

  /** Gives every source a draw and drops the draws of sources that went away. */
  #syncDraws(): void {
    this.#sourcesVersion = this.#sources.version;
    const live = new Set(this.#sources.list);
    for (const [source, entry] of this.#entries) {
      if (live.has(source)) continue;
      entry.draw.dispose();
      this.#entries.delete(source);
    }
    this.#fieldEntries.length = 0;
    this.#tiles.length = 0;
    for (const source of this.#sources.list) {
      let entry = this.#entries.get(source);
      if (entry === undefined) {
        entry = {
          draw: new GrassFieldDraw(this.#three, this.#materials, this.#scene, source),
          color: this.#colors.source(source.params.colorSlot),
          heights: new GrassTileHeights(source.tiles.tilesX * source.tiles.tilesZ),
        };
        this.#entries.set(source, entry);
      }
      this.#fieldEntries.push(entry);
      this.#tiles.push(source.tiles);
    }
  }
}
