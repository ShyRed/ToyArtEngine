/**
 * Kit Grid content (M11 contract §11.1, §9.5): for each Entity with `transform` + `kitGrid`, the
 * cells are auto-tiled on the main thread (`kit_grid_tiling.ts`) and every distinct
 * `(kit, piece, sides, opening, variant)` mesh is generated once through the pool
 * (`{ kind: "generator", generator: "kitPiece" }`), shared across Entities and kept while an
 * Entity uses it. Every cell is an instance; Kit Grid instances do not thin and do not fade.
 * Three-free.
 *
 * An edit re-tiles the grid (linear in its cells) and requests only mesh keys not cached yet; the
 * old content stays drawn until every mesh of the new tiling is ready. An unknown Kit Set, or one
 * whose Generator is not `kitPiece`, draws nothing and warns TAE7913 once.
 *
 * @module
 */

import { type EntityId, type EntityWith, getLogger, isToyArtError, type World } from "@toyart/core";
import {
  type GeneratedMesh,
  type GenerationPool,
  type GeneratorRegistry,
  type RecipeLibrary,
} from "@toyart/procgen";
import { procgenErrors, resolveRecipe } from "@toyart/procgen/generators";
import type { KitSetInfo } from "./avoid_shapes.ts";
import type { GeneratedPlacement, GeneratedSink } from "./generated_types.ts";
import {
  kitGridSignature,
  type KitPieceGroup,
  type KitSetParams,
  tileKitGrid,
} from "./kit_grid_tiling.ts";

type KitGridEntity = EntityWith<"transform" | "kitGrid">;

/** Limits of the `kitPiece@1` cellSize param (a grid's own range is wider). */
const PIECE_CELL_SIZE = { min: 0.5, max: 4 } as const;

interface KitMesh {
  mesh: GeneratedMesh | null;
  readonly users: Set<EntityId>;
}

interface TrackedGrid {
  readonly entity: KitGridEntity;
  signature: string;
  groups: KitPieceGroup[];
}

interface KitSet {
  readonly revision: number;
  readonly params: KitSetParams | null;
  /** Hash of the Kit Set's resolved params: part of every mesh key, so a Kit Set edit regenerates. */
  readonly version: string;
}

/** What {@link KitGridContent} needs. */
export interface KitGridContentContext {
  readonly world: World;
  readonly sink: GeneratedSink;
  readonly pool: () => GenerationPool;
  readonly recipes: RecipeLibrary;
  readonly generators: GeneratorRegistry;
}

/** The Kit Grid Entities of one backend (see the module doc). */
export class KitGridContent {
  readonly #context: KitGridContentContext;
  readonly #tracked = new Map<EntityId, TrackedGrid>();
  readonly #meshes = new Map<string, KitMesh>();
  readonly #kits = new Map<string, KitSet>();
  readonly #warned = new Set<string>();
  readonly #unsubscribe: (() => void)[] = [];
  #inFlight = 0;

  constructor(context: KitGridContentContext) {
    this.#context = context;
    const query = context.world.query({ with: ["transform", "kitGrid"] });
    for (const entity of query) this.#add(entity);
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** Kit Piece jobs submitted and not settled. */
  get pending(): number {
    return this.#inFlight;
  }

  /** Distinct Kit Piece meshes cached. */
  get meshCount(): number {
    return this.#meshes.size;
  }

  /** The tiling and default piece of a Kit Set, or null when it is not a valid Kit Set. */
  kitInfo(kit: string): KitSetInfo | null {
    return this.#kitSet(kit).params;
  }

  /** Each Frame: re-tiles changed grids. */
  sync(): void {
    const revision = this.#context.recipes.revision;
    for (const tracked of this.#tracked.values()) {
      const grid = tracked.entity.kitGrid;
      const signature = `${grid.kit}|${kitGridSignature(grid)}|${revision}`;
      if (signature !== tracked.signature) {
        tracked.signature = signature;
        this.#retile(tracked);
      }
    }
  }

  /** Stops listening and removes every grid's content. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    for (const id of [...this.#tracked.keys()]) this.#remove(id);
  }

  #add(entity: KitGridEntity): void {
    if (this.#tracked.has(entity.id)) return;
    this.#tracked.set(entity.id, { entity, signature: "", groups: [] });
  }

  #remove(id: EntityId): void {
    const tracked = this.#tracked.get(id);
    if (tracked === undefined) return;
    this.#tracked.delete(id);
    this.#releaseKeys(id, tracked.groups);
    this.#context.sink.removeOwner(id);
  }

  #retile(tracked: TrackedGrid): void {
    const { entity } = tracked;
    const kitSet = this.#kitSet(entity.kitGrid.kit);
    const kit = kitSet.params;
    const previous = tracked.groups;
    tracked.groups = kit === null || entity.kitGrid.cells.length === 0
      ? []
      : tileKitGrid(entity.kitGrid, kit).map((group) => ({
        ...group,
        meshKey: `${group.meshKey}|${kitSet.version}`,
      }));
    if (kit === null && entity.kitGrid.kit !== "") {
      this.#warnOnce(entity.id, `"${entity.kitGrid.kit}" is not a kitPiece Generator Preset`);
    }
    for (const group of tracked.groups) this.#request(entity.id, entity.kitGrid.kit, group);
    this.#releaseKeys(entity.id, previous, tracked.groups);
    this.#show(tracked);
  }

  #request(owner: EntityId, kitName: string, group: KitPieceGroup): void {
    let cached = this.#meshes.get(group.meshKey);
    if (cached !== undefined) {
      cached.users.add(owner);
      return;
    }
    cached = { mesh: null, users: new Set([owner]) };
    this.#meshes.set(group.meshKey, cached);
    const entry = cached;
    const overrides = {
      ...group.overrides,
      cellSize: Math.min(
        PIECE_CELL_SIZE.max,
        Math.max(PIECE_CELL_SIZE.min, group.overrides.cellSize),
      ),
    };
    const resolved = resolveRecipe(this.#context.recipes, this.#context.generators, kitName, {
      overrides,
    });
    this.#inFlight++;
    this.#context.pool().run({
      kind: "generator",
      generator: "kitPiece",
      seed: resolved.seed,
      params: resolved.params,
    }).then(
      (result) => {
        this.#inFlight--;
        if (result.kind !== "generator" || this.#meshes.get(group.meshKey) !== entry) return;
        entry.mesh = result.output as GeneratedMesh;
        for (const user of entry.users) {
          const tracked = this.#tracked.get(user);
          if (tracked !== undefined) this.#show(tracked);
        }
      },
      (error: unknown) => {
        this.#inFlight--;
        // Forget the key, so the next edit of a user's grid asks again.
        if (this.#meshes.get(group.meshKey) === entry) this.#meshes.delete(group.meshKey);
        if (error instanceof DOMException && error.name === "AbortError") return;
        this.#warnOnce(owner, isToyArtError(error) ? error.message : String(error));
      },
    );
  }

  /** Hands the grid's placements to the drawables once every mesh of its tiling is ready. */
  #show(tracked: TrackedGrid): void {
    const placements: GeneratedPlacement[] = [];
    for (const group of tracked.groups) {
      const mesh = this.#meshes.get(group.meshKey)?.mesh ?? null;
      if (mesh === null) return;
      const count = group.transforms.length / 5;
      placements.push({
        meshKey: group.meshKey,
        mesh,
        transforms: group.transforms,
        tints: null,
        ranks: new Float32Array(count),
        thins: false,
        fades: false,
      });
    }
    if (placements.length === 0) this.#context.sink.removeOwner(tracked.entity.id);
    else this.#context.sink.setOwner(tracked.entity, placements);
  }

  /** Drops the owner from the keys it no longer uses; unused meshes leave the cache. */
  #releaseKeys(
    owner: EntityId,
    previous: readonly KitPieceGroup[],
    next: readonly KitPieceGroup[] = [],
  ): void {
    const kept = new Set(next.map((group) => group.meshKey));
    for (const group of previous) {
      if (kept.has(group.meshKey)) continue;
      const cached = this.#meshes.get(group.meshKey);
      if (cached === undefined) continue;
      cached.users.delete(owner);
      if (cached.users.size === 0) this.#meshes.delete(group.meshKey);
    }
  }

  #kitSet(kit: string): KitSet {
    const revision = this.#context.recipes.revision;
    const cached = this.#kits.get(kit);
    if (cached !== undefined && cached.revision === revision) return cached;
    let params: KitSet["params"] = null;
    let version = "";
    try {
      const { recipes, generators } = this.#context;
      if (kit !== "" && recipes.has(kit)) {
        const resolved = resolveRecipe(recipes, generators, kit);
        if (resolved.generator === "kitPiece") {
          const p = resolved.params as unknown as KitSetParams;
          params = { tiling: p.tiling, piece: p.piece, opening: p.opening };
          version = hashString(JSON.stringify(resolved.params));
        }
      }
    } catch (error) {
      if (!isToyArtError(error)) throw error;
      getLogger("render").warn(error);
    }
    const set: KitSet = { revision, params, version };
    this.#kits.set(kit, set);
    return set;
  }

  #warnOnce(owner: EntityId, reason: string): void {
    const key = `${owner}|${reason}`;
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    getLogger("render").warn(procgenErrors.invalidKitGrid({ entity: String(owner), reason }));
  }
}

/** FNV-1a of a string as 8 hex digits. */
function hashString(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
