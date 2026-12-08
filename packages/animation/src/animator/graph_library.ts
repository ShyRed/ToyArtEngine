/**
 * Resource "animationGraphs" (M04 §13.2, §18.2): compiled Animation Graphs by Asset ID.
 *
 * The first request of a graph acquires it from the Asset registry (one counted handle per graph,
 * held until the Plugin is torn down). Once the handle is ready, the graph is compiled against its
 * mesh's manifest meta and the registry; the result is cached per Asset ID and handle version, so
 * a hot reload (a new handle version, or a change of the graph's mesh) recompiles it on the next
 * request and animators using it restart (`resetAnimator`). Render reads `get(id)` for clip names,
 * morph names, masks and additive flags once per slot bind.
 *
 * Since M21 (§15.3): built-in graphs and mesh metas ({@link registerBuiltInAnimation}, the Toy
 * Figure glue registers `anim.toy-figure` and `mesh.toy-figure`). A built-in graph needs no Asset;
 * any graph whose `model` is a built-in mesh compiles against that meta. A built-in graph may be
 * reserved first ({@link reserveBuiltInAnimation}) and registered once its code loaded: until then
 * a request of the reserved id waits in `loading` instead of asking the Asset registry.
 *
 * @module
 */

import {
  defineResource,
  getLogger,
  isToyArtError,
  type ToyArtError,
  type Unsubscribe,
  type World,
} from "@toyart/core";
import type { AssetHandle, AssetRegistry, MeshMeta } from "@toyart/assets";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { compileAnimationGraph, type GraphMeshMeta } from "./compile_graph.ts";
import type { CompiledAnimationGraph } from "./compiled_graph.ts";
import type { CompiledGraph } from "./seams.ts";

/** Load state of one graph. */
export type GraphLoadStatus = "unrequested" | "loading" | "ready" | "failed";

/** Resource "animationGraphs". */
export interface AnimationGraphLibrary {
  /** The compiled graph `id` (anim.*), or undefined while it loads or after it failed. Starts loading on first call. */
  get(id: string): CompiledGraph | undefined;
  /** Where `id` stands. */
  status(id: string): GraphLoadStatus;
  /** Why `id` failed (a TAE70xx load error or the TAE5009 compile error), else undefined. */
  error(id: string): ToyArtError | undefined;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    animationGraphs: AnimationGraphLibrary;
  }
}

const log = getLogger("animation");

/** One requested graph. */
interface GraphEntry {
  readonly id: string;
  readonly handle: AssetHandle<unknown> | null;
  status: GraphLoadStatus;
  compiled: CompiledAnimationGraph | null;
  /** Handle version the entry was compiled from (-1 = never). */
  version: number;
  /** Set when the graph's mesh changed: recompile on the next request. */
  dirty: boolean;
  error: ToyArtError | undefined;
  /** Why it failed, in words (TAE5006 cause). */
  cause: string;
}

/** The library implementation (the animator reads compiled graphs through it). */
export class GraphLibrary implements AnimationGraphLibrary {
  readonly #world: World;
  readonly #entries = new Map<string, GraphEntry>();
  readonly #builtInGraphs = new Map<string, Readonly<AnimationGraphDocument>>();
  readonly #builtInMeshes = new Map<string, GraphMeshMeta>();
  /** Built-in graph ids whose documents are not registered yet. */
  readonly #reserved = new Set<string>();
  #unsubscribe: Unsubscribe | null = null;

  constructor(world: World) {
    this.#world = world;
  }

  /** The Game's Asset registry, or null in Games without the assets Plugin. */
  #assets(): AssetRegistry | null {
    const has = this.#world.registry.resources().some((resource) => resource.name === "assets");
    return has ? this.#world.resource("assets") : null;
  }

  get(id: string): CompiledGraph | undefined {
    return this.compiled(id);
  }

  /** The compiled graph with everything the animator needs (allocation-free once compiled). */
  compiled(id: string): CompiledAnimationGraph | undefined {
    // "" is the default of a fresh animator (no graph chosen yet): nothing to load or report.
    if (id === "") return undefined;
    const entry = this.#entries.get(id) ?? this.#start(id);
    const handle = entry.handle;
    if (handle !== null) {
      const status = handle.status;
      if (status === "ready") {
        if (entry.dirty || entry.version !== handle.version) this.#compile(entry, handle);
      } else if (status === "failed" && entry.status !== "failed") {
        this.#fail(entry, handle.error, handle.error?.what ?? "the Asset failed to load");
      }
    }
    return entry.compiled ?? undefined;
  }

  status(id: string): GraphLoadStatus {
    return this.#entries.get(id)?.status ?? "unrequested";
  }

  error(id: string): ToyArtError | undefined {
    return this.#entries.get(id)?.error;
  }

  /** Why `id` failed, in words (empty while it is not failed). */
  failureCause(id: string): string {
    const entry = this.#entries.get(id);
    return entry?.status === "failed" ? entry.cause : "";
  }

  /**
   * Adds built-in graphs (served without an Asset) and mesh metas (a graph naming one as `model`
   * compiles against it). Graphs requested before are compiled again on their next request.
   */
  registerBuiltIn(
    graphs: readonly Readonly<AnimationGraphDocument>[],
    meshes: Readonly<Record<string, GraphMeshMeta>>,
  ): void {
    for (const [id, meta] of Object.entries(meshes)) this.#builtInMeshes.set(id, meta);
    for (const graph of graphs) {
      this.#builtInGraphs.set(graph.id, graph);
      this.#reserved.delete(graph.id);
      const entry = this.#entries.get(graph.id);
      if (entry === undefined) continue;
      if (entry.handle !== null && entry.handle.status !== "released") entry.handle.release();
      this.#entries.delete(graph.id);
    }
    for (const entry of this.#entries.values()) {
      if (entry.compiled === null || Object.hasOwn(meshes, entry.compiled.document.model)) {
        entry.dirty = true;
      }
    }
  }

  /**
   * Reserves built-in graph ids whose documents load later: a request waits in `loading` (no
   * Asset lookup, no error) until {@link registerBuiltIn} adds the document.
   */
  reserveBuiltIn(ids: readonly string[]): void {
    for (const id of ids) {
      if (!this.#builtInGraphs.has(id)) this.#reserved.add(id);
    }
  }

  /** Releases every handle (Plugin teardown). */
  dispose(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    for (const entry of this.#entries.values()) {
      if (entry.handle !== null && entry.handle.status !== "released") entry.handle.release();
    }
    this.#entries.clear();
  }

  #start(id: string): GraphEntry {
    const builtIn = this.#builtInGraphs.get(id);
    if (builtIn !== undefined) return this.#startBuiltIn(id, builtIn);
    if (this.#reserved.has(id)) return this.#startReserved(id);
    const assets = this.#assets();
    const entry: GraphEntry = {
      id,
      handle: assets === null ? null : assets.acquire(id),
      status: "loading",
      compiled: null,
      version: -1,
      dirty: false,
      error: undefined,
      cause: "",
    };
    this.#entries.set(id, entry);
    if (assets === null) {
      this.#fail(entry, undefined, "the Game has no Asset registry (assets Plugin)");
    } else if (this.#unsubscribe === null) {
      this.#unsubscribe = assets.onChange((change) => this.#markChanged(change.id));
    }
    return entry;
  }

  /** A reserved built-in graph: loading, no handle, until its document is registered. */
  #startReserved(id: string): GraphEntry {
    const entry: GraphEntry = {
      id,
      handle: null,
      status: "loading",
      compiled: null,
      version: 0,
      dirty: false,
      error: undefined,
      cause: "",
    };
    this.#entries.set(id, entry);
    return entry;
  }

  /** A built-in graph: compiled at once against its mesh meta, no handle. */
  #startBuiltIn(id: string, doc: Readonly<AnimationGraphDocument>): GraphEntry {
    const entry: GraphEntry = {
      id,
      handle: null,
      status: "loading",
      compiled: null,
      version: 0,
      dirty: false,
      error: undefined,
      cause: "",
    };
    this.#entries.set(id, entry);
    const meta = this.#builtInMeshes.get(doc.model);
    if (meta === undefined) {
      this.#fail(entry, undefined, `its mesh "${doc.model}" is not a built-in mesh meta`);
    } else this.#compileWith(entry, doc, meta);
    return entry;
  }

  /** A changed Asset: the graph itself (its handle version changes too) or a graph's mesh. */
  #markChanged(id: string): void {
    for (const entry of this.#entries.values()) {
      if (entry.id === id || entry.compiled?.document.model === id) entry.dirty = true;
    }
  }

  #compile(entry: GraphEntry, handle: AssetHandle<unknown>): void {
    entry.version = handle.version;
    entry.dirty = false;
    const doc = handle.value as Readonly<AnimationGraphDocument> | undefined;
    const assets = this.#assets();
    if (doc === undefined || assets === null || doc.type !== "animationGraph") {
      return this.#fail(entry, undefined, `"${entry.id}" is not an animationGraph document`);
    }
    const builtIn = this.#builtInMeshes.get(doc.model);
    if (builtIn !== undefined) return this.#compileWith(entry, doc, builtIn);
    const mesh = assets.entry(doc.model);
    const meta = mesh?.meta as Partial<MeshMeta> | undefined;
    if (mesh === undefined || mesh.type !== "mesh" || meta?.clips === undefined) {
      return this.#fail(
        entry,
        undefined,
        `its mesh "${doc.model}" is not a mesh in the Asset Manifest (no clip metadata)`,
      );
    }
    this.#compileWith(entry, doc, {
      bones: meta.bones ?? [],
      clips: meta.clips,
      morphs: meta.morphs ?? [],
    });
  }

  #compileWith(
    entry: GraphEntry,
    doc: Readonly<AnimationGraphDocument>,
    meta: GraphMeshMeta,
  ): void {
    try {
      entry.compiled = compileAnimationGraph(doc, meta, this.#world.registry);
      entry.status = "ready";
      entry.error = undefined;
      entry.cause = "";
    } catch (error) {
      if (!isToyArtError(error)) throw error;
      log.error(error);
      this.#fail(
        entry,
        error,
        `it does not compile (${error.code}, ${error.problems.length} problem(s))`,
      );
    }
  }

  #fail(entry: GraphEntry, error: ToyArtError | undefined, cause: string): void {
    entry.status = "failed";
    entry.compiled = null;
    entry.error = error;
    entry.cause = cause;
  }
}

/** The Resource definition (the animation Plugin registers it). */
export const AnimationGraphsResource = defineResource("animationGraphs", {
  doc:
    "Compiled Animation Graphs by Asset ID (anim.*): clip, morph and mask tables for render, state machines for the animator.",
  create: (world): AnimationGraphLibrary => new GraphLibrary(world),
});

/** The World's library with its internal members. */
export function graphLibraryOf(world: World): GraphLibrary {
  return world.resource("animationGraphs") as GraphLibrary;
}

/**
 * Registers built-in Animation Graphs and mesh metas on the World's `animationGraphs` Resource
 * (M21 §15.3): the graphs are served without an Asset, and any graph whose `model` names one of
 * the meshes compiles against that meta. Idempotent; animators bound to a replaced graph rebind.
 */
export function registerBuiltInAnimation(
  world: World,
  graphs: readonly Readonly<AnimationGraphDocument>[],
  meshes: Readonly<Record<string, GraphMeshMeta>>,
): void {
  graphLibraryOf(world).registerBuiltIn(graphs, meshes);
}

/**
 * Reserves built-in Animation Graph ids whose documents register later (M21 §2.3: the Toy Figure
 * graph loads with the first `toyFigure`): an animator bound to one waits, without an Asset
 * lookup or an error, until {@link registerBuiltInAnimation} adds it.
 */
export function reserveBuiltInAnimation(world: World, ids: readonly string[]): void {
  graphLibraryOf(world).reserveBuiltIn(ids);
}
