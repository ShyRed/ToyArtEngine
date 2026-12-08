/**
 * Grass Bender upload (REN-38; M21 contract §12.2): each Frame the {@link GRASS_MAX_BENDERS}
 * `grassBender` Entities nearest the view are packed into one fixed `Float32Array` of
 * `GRASS_MAX_BENDERS × GRASS_BENDER_STRIDE` floats (x, y, z, radius, strength), the contents of
 * the grass material's bender uniform array. Unused slots get radius 0, which the vertex stage
 * (and {@link grassBendOffset}) skips. Three-free and allocation-free per Frame (I7).
 *
 * @module
 */

import type { EntityId, EntityWith, Unsubscribe, World } from "@toyart/core";
import { GRASS_BENDER_STRIDE } from "../../grass/grass_bend.ts";
import { GRASS_MAX_BENDERS } from "../../grass/grass_types.ts";
import "../../components.ts";

/** A bender Entity: a transform and a `grassBender`. */
type BenderEntity = EntityWith<"transform" | "grassBender">;

/** A point in world (or render) space. */
export interface BenderPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * The bender uniform's contents and the Entities it is chosen from. Call {@link start} once, then
 * {@link update} every Frame.
 */
export class GrassBenders {
  /** Packed benders, nearest first; `count` slots are live, the rest have radius 0. */
  readonly packed = new Float32Array(GRASS_MAX_BENDERS * GRASS_BENDER_STRIDE);
  /** Benders packed by the last {@link update}. */
  count = 0;
  readonly #world: World;
  readonly #entities: BenderEntity[] = [];
  readonly #indexOf = new Map<EntityId, number>();
  readonly #unsubscribe: Unsubscribe[] = [];
  /** Entity indices of the nearest benders and their squared distances (sorted prefix). */
  readonly #nearest = new Int32Array(GRASS_MAX_BENDERS);
  readonly #distance = new Float64Array(GRASS_MAX_BENDERS);

  constructor(world: World) {
    this.#world = world;
  }

  /** Subscribes to `grassBender` Entities (existing ones are added at once). */
  start(): void {
    const query = this.#world.query({ with: ["transform", "grassBender"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /**
   * Packs the benders nearest `view` (world space) with positions relative to `origin` (the
   * Floating Origin; render space = world − origin). Returns the number packed. Allocation-free.
   */
  update(view: BenderPoint, origin: BenderPoint): number {
    const count = this.#selectNearest(view);
    const packed = this.packed;
    for (let slot = 0; slot < GRASS_MAX_BENDERS; slot++) {
      const base = slot * GRASS_BENDER_STRIDE;
      if (slot >= count) {
        packed[base] = 0;
        packed[base + 1] = 0;
        packed[base + 2] = 0;
        packed[base + 3] = 0;
        packed[base + 4] = 0;
        continue;
      }
      const entity = this.#entities[this.#nearest[slot]];
      const position = entity.transform.position;
      packed[base] = position.x - origin.x;
      packed[base + 1] = position.y - origin.y;
      packed[base + 2] = position.z - origin.z;
      packed[base + 3] = entity.grassBender.radius;
      packed[base + 4] = entity.grassBender.strength;
    }
    this.count = count;
    return count;
  }

  /** Stops listening and forgets every bender. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#entities.length = 0;
    this.#indexOf.clear();
    this.packed.fill(0);
    this.count = 0;
  }

  /** Insertion of every bender into the sorted prefix of the nearest ones. */
  #selectNearest(view: BenderPoint): number {
    let count = 0;
    const nearest = this.#nearest;
    const distance = this.#distance;
    for (let index = 0; index < this.#entities.length; index++) {
      const entity = this.#entities[index];
      if (!(entity.grassBender.radius > 0) || !(entity.grassBender.strength > 0)) continue;
      const position = entity.transform.position;
      const dx = position.x - view.x;
      const dy = position.y - view.y;
      const dz = position.z - view.z;
      const d = dx * dx + dy * dy + dz * dz;
      let slot = count;
      while (slot > 0 && distance[slot - 1] > d) slot--;
      if (slot >= GRASS_MAX_BENDERS) continue;
      const last = count < GRASS_MAX_BENDERS ? count : GRASS_MAX_BENDERS - 1;
      for (let move = last; move > slot; move--) {
        nearest[move] = nearest[move - 1];
        distance[move] = distance[move - 1];
      }
      nearest[slot] = index;
      distance[slot] = d;
      if (count < GRASS_MAX_BENDERS) count++;
    }
    return count;
  }

  #add(entity: BenderEntity): void {
    if (this.#indexOf.has(entity.id)) return;
    this.#indexOf.set(entity.id, this.#entities.length);
    this.#entities.push(entity);
  }

  #remove(id: EntityId): void {
    const index = this.#indexOf.get(id);
    if (index === undefined) return;
    this.#indexOf.delete(id);
    const last = this.#entities.pop();
    if (last !== undefined && index < this.#entities.length) {
      this.#entities[index] = last;
      this.#indexOf.set(last.id, index);
    }
  }
}
