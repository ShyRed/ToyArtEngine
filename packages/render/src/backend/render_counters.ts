/**
 * Render counters and the recompile guard (M03 contract §8.6, invariant U3).
 *
 * - `nodeBuilds`: every node build since start (`renderer.debug.onNodeBuilderCreated`; cumulative).
 * - `pipelinesCreated`: render and compute pipelines created since start (wraps the backend's
 *   `createRenderPipeline` / `createComputePipeline`; cumulative). `programsCreated` likewise
 *   counts `createProgram` calls; `programs` is three's net live count (`info.memory.programs`).
 * - The guard watches render objects, not materials: three.js builds one cached material once per
 *   variant (receiveShadow, attribute set, instancing, render context), which is legitimate. A
 *   rebuild of an existing draw shows up as a *new* three.js `RenderObject` for the same
 *   (object, material, render context) chain (`RenderObjects.get` disposes the old one when its
 *   cache key changed), so the guard counts node acquisitions per chain in a wrapper around the
 *   node manager's `getForRender` and flags a node build for a chain that already had nodes. That
 *   happens only when a cache-keyed input of an existing draw changed (material property, geometry
 *   attributes, lights, fog, camera type, receiveShadow). Outside the exemption window (Quality
 *   switch, projection change, prewarm, capture warm-up) it logs TAE2013 once per material key and
 *   render context. First builds of new render objects are never flagged.
 *
 * Private three.js members (`backend.create*`, `renderer._nodes`) are pinned to three 0.187,
 * isolated in this file and covered by the GPU test.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { renderErrors } from "../render_errors.ts";
import type { RenderCountersApi } from "./seams.ts";
import {
  livePipelineCount,
  type PipelineCacheOwner,
  PipelinesSinceWarmUp,
} from "./quality/pipeline_count.ts";

/** The three.js `RenderObject` members the guard reads. */
export interface GuardedRenderObject {
  readonly object: { readonly name?: string; readonly userData?: Record<string, unknown> };
  readonly material: { readonly name?: string; readonly type?: string };
  readonly context: { readonly id?: number };
}

/** The renderer members the counters wrap (three 0.187 `Renderer`, partly private). */
export interface CountedRenderer {
  readonly debug: { onNodeBuilderCreated: ((builder: unknown, target: unknown) => void) | null };
  readonly info: { readonly memory: { readonly programs: number } };
  readonly backend: {
    createProgram(...args: unknown[]): unknown;
    createRenderPipeline(...args: unknown[]): unknown;
    createComputePipeline(...args: unknown[]): unknown;
  };
  readonly _nodes: {
    get(renderObject: unknown): { nodeBuilderState?: unknown };
    getForRender(renderObject: unknown, yieldFn?: unknown): unknown;
  };
}

/** Options of {@link RenderCounters}. */
export interface RenderCountersOptions {
  /** The running style transition (a label for TAE2013), or null. Default: none. */
  readonly transition?: () => number | null;
}

type ChainCounts = WeakMap<object, WeakMap<object, Map<number, number>>>;

const log = getLogger("render");

/** The counters and the guard of one renderer (see the module doc). */
export class RenderCounters implements RenderCountersApi {
  nodeBuilds = 0;
  pipelinesCreated = 0;
  programsCreated = 0;
  /** TAE2013 occurrences since start (the overlay's "rebuilds"). */
  unexpectedRecompiles = 0;
  readonly #renderer: CountedRenderer;
  readonly #options: RenderCountersOptions;
  readonly #acquisitions: ChainCounts = new WeakMap();
  /** Render objects already counted (an async build can be asked for twice before it lands). */
  readonly #acquired = new WeakSet<object>();
  readonly #warned = new Set<string>();
  readonly #restore: (() => void)[] = [];
  readonly #sinceWarmUp = new PipelinesSinceWarmUp();
  #exemptions = 0;
  /** The fresh render object whose getForRender call is running, and its earlier acquisitions. */
  #pending: object | null = null;
  #pendingEarlier = 0;

  constructor(renderer: CountedRenderer, options: RenderCountersOptions = {}) {
    this.#renderer = renderer;
    this.#options = options;
    const previousHook = renderer.debug.onNodeBuilderCreated;
    renderer.debug.onNodeBuilderCreated = (builder, target) => {
      previousHook?.(builder, target);
      this.#onBuild(target);
    };
    this.#restore.push(() => {
      renderer.debug.onNodeBuilderCreated = previousHook;
    });
    this.#wrap(renderer.backend, "createProgram", () => this.programsCreated++);
    const created = () => {
      this.pipelinesCreated++;
      this.#sinceWarmUp.created(this.#exemptions > 0);
    };
    this.#wrap(renderer.backend, "createRenderPipeline", created);
    this.#wrap(renderer.backend, "createComputePipeline", created);
    this.#wrapGetForRender(renderer._nodes);
  }

  /** Live GPU shader stages (net; hides churn, so tests check the cumulative counters too). */
  get programs(): number {
    return this.#renderer.info.memory.programs;
  }

  /** Since M21 (§9.2): render pipelines (WebGPU) or programs (WebGL2) alive now. */
  get pipelines(): number {
    return livePipelineCount(this.#renderer as PipelineCacheOwner);
  }

  /** Since M21 (§9.2): pipelines created outside the exemption windows since the last warm-up. */
  get pipelinesSinceWarmUp(): number {
    return this.#sinceWarmUp.count;
  }

  /** Since M21 (§9.2): a warm-up (Level or Quality switch) finished. */
  markWarmedUp(): void {
    this.#sinceWarmUp.markWarmedUp();
  }

  /** True inside an exemption window. */
  get exempt(): boolean {
    return this.#exemptions > 0;
  }

  beginQualitySwitch(): void {
    this.#exemptions++;
  }

  endQualitySwitch(): void {
    if (this.#exemptions > 0) this.#exemptions--;
  }

  /** Removes every wrapper (renderer disposal). */
  dispose(): void {
    for (const restore of this.#restore.splice(0).reverse()) restore();
  }

  #wrap<K extends "createProgram" | "createRenderPipeline" | "createComputePipeline">(
    target: CountedRenderer["backend"],
    key: K,
    count: () => void,
  ): void {
    const original = target[key];
    if (typeof original !== "function") return;
    target[key] = function (this: unknown, ...args: unknown[]) {
      count();
      return original.apply(this, args);
    } as CountedRenderer["backend"][K];
    this.#restore.push(() => {
      target[key] = original;
    });
  }

  #wrapGetForRender(nodes: CountedRenderer["_nodes"]): void {
    const original = nodes.getForRender;
    if (typeof original !== "function") return;
    // deno-lint-ignore no-this-alias
    const counters = this;
    nodes.getForRender = function (this: unknown, renderObject: unknown, yieldFn?: unknown) {
      const fresh = isRenderObject(renderObject) &&
        !counters.#acquired.has(renderObject as object) &&
        nodes.get(renderObject).nodeBuilderState === undefined;
      if (!fresh) return original.call(this, renderObject, yieldFn);
      const earlier = counters.#acquire(renderObject as GuardedRenderObject);
      const outerPending = counters.#pending;
      const outerEarlier = counters.#pendingEarlier;
      counters.#pending = renderObject as object;
      counters.#pendingEarlier = earlier;
      try {
        return original.call(this, renderObject, yieldFn);
      } finally {
        counters.#pending = outerPending;
        counters.#pendingEarlier = outerEarlier;
      }
    };
    this.#restore.push(() => {
      nodes.getForRender = original;
    });
  }

  /** Counts one node acquisition of the render object's chain; returns the earlier count. */
  #acquire(renderObject: GuardedRenderObject): number {
    this.#acquired.add(renderObject);
    let byMaterial = this.#acquisitions.get(renderObject.object);
    if (byMaterial === undefined) {
      byMaterial = new WeakMap();
      this.#acquisitions.set(renderObject.object, byMaterial);
    }
    let byContext = byMaterial.get(renderObject.material);
    if (byContext === undefined) {
      byContext = new Map();
      byMaterial.set(renderObject.material, byContext);
    }
    const contextId = renderObject.context?.id ?? -1;
    const earlier = byContext.get(contextId) ?? 0;
    byContext.set(contextId, earlier + 1);
    return earlier;
  }

  #onBuild(target: unknown): void {
    this.nodeBuilds++;
    if (target === null || target !== this.#pending || this.#pendingEarlier === 0) return;
    if (this.#exemptions > 0) return;
    const renderObject = target as GuardedRenderObject;
    const materialKey = renderObject.material.name || renderObject.material.type || "material";
    const contextId = renderObject.context?.id ?? -1;
    this.unexpectedRecompiles++;
    const warnKey = `${materialKey}|${contextId}`;
    if (this.#warned.has(warnKey)) return;
    this.#warned.add(warnKey);
    const entity = renderObject.object.userData?.entityId;
    log.warn(
      renderErrors.unexpectedRecompile({
        materialKey,
        entity: typeof entity === "number" ? entity : null,
        context: `render context ${contextId}`,
        transition: this.#options.transition?.() ?? null,
      }),
    );
  }
}

function isRenderObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && "object" in value && "material" in value;
}
