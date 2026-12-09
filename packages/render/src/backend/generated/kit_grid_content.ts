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
 * whose Generator is not `kitPiece`, draws nothing and warns TAE7913 once. A mesh stays cached
 * while the grid's last shown tiling uses it; a regenerated mesh of a key is drawn under
 * `<key>@<id>`, so a key never names two mesh objects while the drawables swap.
 *
 * - The Kit Set is resolved with the grid's seed (§12.5), as the Kit Grid colliders resolve it, so
 *   ranged params (`height: [1, 1.6]`) give the drawn pieces and the collider boxes one value; the
 *   mesh key carries a hash of those seed-resolved params.
 * - Cells that are duplicated or out of (y, z, x) order (TAE7913, §9.5) warn once and are drawn
 *   deduplicated and sorted, one instance per cell.
 * - A cell size outside the piece's range draws the clamped piece scaled to the cell along X and
 *   Z (`kit_grid_tiling.ts`); its wall thickness is generated divided by that scale, so the drawn
 *   thickness is the Kit Set's.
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
  checkedKitGrid,
  hashString,
  kitGridSignature,
  type KitPieceGroup,
  type KitSetParams,
  tileKitGrid,
} from "./kit_grid_tiling.ts";
import { swapRemove } from "./swap_remove.ts";

type KitGridEntity = EntityWith<"transform" | "kitGrid">;

/** Limits of the `kitPiece@1` thickness param. */
const PIECE_THICKNESS = { min: 0.05, max: 1 } as const;

interface KitMesh {
  /**
   * Distinguishes this mesh object from an earlier one of the same key: the drawn mesh key is
   * `<key>@<id>`, because the drawables may still hold the earlier object under its key while the
   * new one is shown (the mesh cache refuses one key for two meshes).
   */
  readonly id: number;
  mesh: GeneratedMesh | null;
  readonly users: Set<EntityId>;
}

interface TrackedGrid {
  readonly entity: KitGridEntity;
  /** What the groups were tiled from: kit name, data hash and library revision. */
  kit: string;
  hash: number;
  revision: number;
  groups: KitPieceGroup[];
  /**
   * The groups last handed to the drawables. Their meshes stay cached while drawn, so a key that
   * leaves the tiling and comes back before the new tiling shows keeps its mesh object (the mesh
   * cache refuses one key for two meshes).
   */
  shown: KitPieceGroup[];
}

interface KitSet {
  readonly params: KitSetParams | null;
  /** The resolved wall thickness, meters. */
  readonly thickness: number;
  /**
   * Hash of the Kit Set's params resolved with the grid's seed: part of every mesh key, so a Kit
   * Set edit or a new grid seed regenerates.
   */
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
  /** The values of `#tracked`, walked every Frame. */
  readonly #list: TrackedGrid[] = [];
  readonly #meshes = new Map<string, KitMesh>();
  /** Resolved Kit Sets by `kit|seed`, for the library revision {@link #kitsRevision}. */
  readonly #kits = new Map<string, KitSet>();
  #kitsRevision = -1;
  readonly #warned = new Set<string>();
  readonly #unsubscribe: (() => void)[] = [];
  #inFlight = 0;
  #nextMeshId = 0;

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
    return this.#kitSet(kit, 0).params;
  }

  /** Each Frame: re-tiles changed grids (compared by kit, data hash and revision: no allocation). */
  sync(): void {
    const revision = this.#context.recipes.revision;
    const list = this.#list;
    for (let index = 0; index < list.length; index++) {
      const tracked = list[index];
      const grid = tracked.entity.kitGrid;
      const hash = kitGridSignature(grid);
      if (grid.kit === tracked.kit && hash === tracked.hash && revision === tracked.revision) {
        continue;
      }
      tracked.kit = grid.kit;
      tracked.hash = hash;
      tracked.revision = revision;
      this.#retile(tracked);
    }
  }

  /** Stops listening and removes every grid's content. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    for (const id of [...this.#tracked.keys()]) this.#remove(id);
  }

  #add(entity: KitGridEntity): void {
    if (this.#tracked.has(entity.id)) return;
    const tracked: TrackedGrid = {
      entity,
      kit: "",
      hash: 0,
      revision: -1,
      groups: [],
      shown: [],
    };
    this.#tracked.set(entity.id, tracked);
    this.#list.push(tracked);
  }

  #remove(id: EntityId): void {
    const tracked = this.#tracked.get(id);
    if (tracked === undefined) return;
    this.#tracked.delete(id);
    swapRemove(this.#list, tracked);
    this.#releaseKeys(id, [...tracked.groups, ...tracked.shown]);
    this.#context.sink.removeOwner(id);
  }

  #retile(tracked: TrackedGrid): void {
    const { entity } = tracked;
    const grid = entity.kitGrid;
    const kitSet = this.#kitSet(grid.kit, grid.seed);
    const kit = kitSet.params;
    const previous = tracked.groups;
    tracked.groups = kit === null || grid.cells.length === 0
      ? []
      : tileKitGrid(this.#checkedGrid(entity), kit).map((group) => ({
        ...group,
        meshKey: `${group.meshKey}|${kitSet.version}`,
      }));
    if (kit === null && grid.kit !== "") {
      this.#warnOnce(entity.id, `"${grid.kit}" is not a kitPiece Generator Preset`);
    }
    for (const group of tracked.groups) this.#request(entity.id, grid, kitSet, group);
    this.#releaseKeys(entity.id, previous, [...tracked.groups, ...tracked.shown]);
    this.#show(tracked);
  }

  /** The grid with its cells deduplicated and sorted when they break TAE7913 (warned once). */
  #checkedGrid(entity: KitGridEntity): KitGridEntity["kitGrid"] {
    const { grid, problem } = checkedKitGrid(`Entity ${entity.id}`, entity.kitGrid);
    if (problem !== null) {
      const key = `${entity.id}|${problem.message}`;
      if (!this.#warned.has(key)) {
        this.#warned.add(key);
        getLogger("render").warn(problem);
      }
    }
    return grid;
  }

  #request(
    owner: EntityId,
    grid: KitGridEntity["kitGrid"],
    kitSet: KitSet,
    group: KitPieceGroup,
  ): void {
    let cached = this.#meshes.get(group.meshKey);
    if (cached !== undefined) {
      cached.users.add(owner);
      return;
    }
    cached = { id: ++this.#nextMeshId, mesh: null, users: new Set([owner]) };
    this.#meshes.set(group.meshKey, cached);
    const entry = cached;
    const overrides: Record<string, unknown> = { ...group.overrides };
    if (group.footprintScale !== 1) {
      // Drawn scaled by footprintScale along X and Z: generate the wall thinner (or thicker).
      overrides.thickness = Math.min(
        PIECE_THICKNESS.max,
        Math.max(PIECE_THICKNESS.min, kitSet.thickness / group.footprintScale),
      );
    }
    const resolved = resolveRecipe(this.#context.recipes, this.#context.generators, grid.kit, {
      seed: grid.seed,
      overrides,
    });
    this.#inFlight++;
    this.#context.pool().run({
      kind: "generator",
      generator: "kitPiece",
      seed: resolved.seed,
      params: resolved.params,
    }, { cache: true }).then(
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
      const cached = this.#meshes.get(group.meshKey);
      const mesh = cached?.mesh ?? null;
      if (cached === undefined || mesh === null) return;
      const count = group.transforms.length / 5;
      placements.push({
        meshKey: `${group.meshKey}@${cached.id}`,
        mesh,
        transforms: group.transforms,
        tints: null,
        ranks: new Float32Array(count),
        thins: false,
        fades: false,
        footprintScale: group.footprintScale,
      });
    }
    if (placements.length === 0) this.#context.sink.removeOwner(tracked.entity.id);
    else this.#context.sink.setOwner(tracked.entity, placements);
    const previous = tracked.shown;
    tracked.shown = tracked.groups;
    this.#releaseKeys(tracked.entity.id, previous, tracked.groups);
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

  /** The Kit Set `kit` resolved with `seed` (cached per library revision). */
  #kitSet(kit: string, seed: number): KitSet {
    const revision = this.#context.recipes.revision;
    if (revision !== this.#kitsRevision) {
      this.#kits.clear();
      this.#kitsRevision = revision;
    }
    const cacheKey = `${kit}|${seed}`;
    const cached = this.#kits.get(cacheKey);
    if (cached !== undefined) return cached;
    let params: KitSet["params"] = null;
    let thickness = 0;
    let version = "";
    try {
      const { recipes, generators } = this.#context;
      if (kit !== "" && recipes.has(kit)) {
        const resolved = resolveRecipe(recipes, generators, kit, { seed });
        if (resolved.generator === "kitPiece") {
          const p = resolved.params as unknown as KitSetParams & { readonly thickness: number };
          params = { tiling: p.tiling, piece: p.piece, opening: p.opening };
          thickness = p.thickness;
          version = hashString(JSON.stringify(resolved.params));
        }
      }
    } catch (error) {
      if (!isToyArtError(error)) throw error;
      getLogger("render").warn(error);
    }
    const set: KitSet = { params, thickness, version };
    this.#kits.set(cacheKey, set);
    return set;
  }

  #warnOnce(owner: EntityId, reason: string): void {
    const key = `${owner}|${reason}`;
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    getLogger("render").warn(procgenErrors.invalidKitGrid({ entity: String(owner), reason }));
  }
}
