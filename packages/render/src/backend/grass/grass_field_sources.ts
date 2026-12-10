/**
 * The Grass Fields of the current Level (REN-38; M21 contract §12.1, §12.2): authored `grassField`
 * Entities (`authored_grass_fields.ts`) and, in an Open World, one implicit field per Chunk built
 * at full detail (`chunk_grass_fields.ts`), gathered into one list of
 * {@link GrassFieldSource}s, authored first. Three-free; `grass_renderer.ts` gives every source
 * its draw.
 *
 * @module
 */

import type { Unsubscribe, World } from "@toyart/core";
import type { CameraPhysics } from "../../render_plugin.ts";
import { AuthoredGrassFields } from "./authored_grass_fields.ts";
import { ChunkGrassFields } from "./chunk_grass_fields.ts";
import type { GrassFieldSource } from "./grass_field_source.ts";

/** The Grass Field sources of one backend (see the module doc). */
export class GrassFieldSources {
  /** Every live source (authored first, then Open World Chunks). Rebuilt on changes only. */
  readonly list: GrassFieldSource[] = [];
  /** Bumps whenever {@link list} changes. */
  version = 0;
  readonly #world: World;
  readonly #authored: AuthoredGrassFields;
  readonly #chunks = new ChunkGrassFields();
  /** Authored sources at the front of {@link list}. */
  #authoredSources = 0;
  readonly #unsubscribe: Unsubscribe[] = [];

  constructor(world: World, physics?: CameraPhysics) {
    this.#world = world;
    this.#authored = new AuthoredGrassFields(physics);
  }

  /** Subscribes to `grassField` Entities and, when registered, to `criticalInput` Entities. */
  start(): void {
    const fields = this.#world.query({ with: ["transform", "grassField"] });
    this.#unsubscribe.push(
      fields.onEntityAdded((entity) => this.#authored.add(entity)),
      fields.onEntityRemoved((entity) => {
        if (this.#authored.remove(entity.id)) this.#rebuildList();
      }),
    );
    if (this.#world.registry.component("criticalInput") === undefined) return;
    const chunks = this.#world.query({ with: ["criticalInput"] });
    this.#unsubscribe.push(
      chunks.onEntityAdded((entity) => this.#chunks.addUser(entity.id, entity.criticalInput)),
      chunks.onEntityRemoved((entity) => {
        if (this.#chunks.removeUser(entity.id)) this.#rebuildList();
      }),
    );
  }

  /** Once per Frame: rebuilds changed fields and refreshes one row of ground heights. */
  update(): void {
    const authoredChanged = this.#authored.update();
    const chunksChanged = this.#chunks.update(this.#world);
    if (authoredChanged || chunksChanged) this.#rebuildList();
    this.#authored.refreshHeights(this.list, this.#authoredSources);
  }

  /**
   * Rebuilds changed fields and refreshes every row of ground heights at once (a deterministic
   * capture's settle step, M21 §16), instead of the one row per Frame of {@link update}.
   */
  settleHeights(): void {
    const authoredChanged = this.#authored.update();
    const chunksChanged = this.#chunks.update(this.#world);
    if (authoredChanged || chunksChanged) this.#rebuildList();
    this.#authored.refreshAllHeights(this.list, this.#authoredSources);
  }

  /**
   * Ground height rows not filled yet (M24 §3.4 `grass-heights`): authored fields only, since Open
   * World fields take their heights from the Chunk's terrain when built.
   */
  get pendingHeightRows(): number {
    return this.#authored.pendingRows;
  }

  /** Rows of {@link pendingHeightRows} filled since creation. */
  get completedHeightRows(): number {
    return this.#authored.completedRows;
  }

  /** Stops listening and forgets every source. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#authored.clear();
    this.#authoredSources = 0;
    this.#chunks.clear();
    this.list.length = 0;
    this.version++;
  }

  #rebuildList(): void {
    this.list.length = 0;
    this.#authored.collect(this.list);
    this.#authoredSources = this.list.length;
    this.#chunks.collect(this.list);
    this.version++;
  }
}
