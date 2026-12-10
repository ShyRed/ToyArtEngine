/**
 * The per-pass draw counter (PERF-17, M24 contract §4.2): wraps one renderer instance's
 * `info.update`, `info.reset`, `render` and its backend's `draw`, and attributes every draw:
 *
 * 1. inside a shadow-map render (the enclosing `render` call's scene name starts with
 *    `Shadow Map`, as three 0.187's `ShadowNode.renderShadow` names it) to that shadow map, and
 *    when the object carries a tag ({@link tagRenderPass}) also to the shadow map's `tagged`;
 * 2. else to the object's tag, if any;
 * 3. else to the kind of the enclosing render call (see {@link renderKindOf}).
 *
 * Both three 0.187 backends call `info.update(object, count, instanceCount)` exactly once per
 * draw (`WebGPUBackend.draw`, `WebGLBufferRenderer.render`/`renderInstances`/`renderMultiDraw`),
 * and `info.update` is the method three adds `drawCalls` and `triangles` in, so the per-pass sums
 * equal `info.render.drawCalls` and `info.render.triangles` by construction (I3). The window is
 * the same as theirs: the counts restart in `info.reset()`; {@link RenderPassCounter.publish}
 * copies them into the preallocated {@link RenderPassCounter.report} next to `drawCalls`.
 *
 * Materials: the backend's `draw(renderObject, info)` names the material three draws with (the
 * shadow material inside shadow maps, a group's material for a multi-material mesh), so the
 * counter remembers it for the `info.update` inside; without it the object's own material counts.
 * Distinct materials are counted with a per-pass `WeakMap` of the last report window that saw
 * them, so a warm Frame allocates nothing (I4).
 *
 * Private three.js members (`backend.draw`) are pinned to three 0.187, as in `render_counters.ts`.
 *
 * @module
 */

import {
  RENDER_PASS_NAMES,
  type RenderPassName,
  type RenderPassReport,
} from "../../render_passes.ts";
import { RENDER_KIND_KEY } from "./render_pass_tags.ts";
import {
  type CountedObject,
  firstMaterial,
  INITIAL_STACK,
  isObject,
  newShadowCounts,
  newShadowSlot,
  OTHER,
  PASS_COUNT,
  type PassCountedRenderer,
  type PassCounts,
  passIndex,
  type RenderKind,
  renderKindOf,
  SHADOW_MAP_PREFIX,
  type ShadowCounts,
  type ShadowSlot,
  TAG_PASSES,
  tagIndex,
} from "./render_pass_kinds.ts";

export type {
  CountedInfo,
  CountedObject,
  PassCountedRenderer,
  RenderKind,
} from "./render_pass_kinds.ts";

const counters = new WeakMap<object, RenderPassCounter>();

/**
 * Installs the counter on `renderer` (once per instance; a second call returns the first
 * counter). Call it before the renderer's first render.
 */
export function installRenderPassCounter(renderer: PassCountedRenderer): RenderPassCounter {
  let counter = counters.get(renderer);
  if (counter === undefined) {
    counter = new RenderPassCounter(renderer);
    counters.set(renderer, counter);
  }
  return counter;
}

/**
 * Attributes the unmarked render calls until {@link leaveRenderKind} to `kind` (renders of
 * three-owned meshes, e.g. the PMREM filter of the environment map). No-op without a counter.
 */
export function enterRenderKind(renderer: object, kind: RenderKind): void {
  counters.get(renderer)?.enter(kind);
}

/** Ends the innermost {@link enterRenderKind}. No-op without a counter. */
export function leaveRenderKind(renderer: object): void {
  counters.get(renderer)?.leave();
}

/** The per-pass counter of one renderer (see the module doc). */
export class RenderPassCounter {
  /**
   * The last published report (`RenderStats.passes`): written in place by {@link publish}; the
   * `tagged` record of a shadow map always holds all four tags.
   */
  readonly report: RenderPassReport;
  readonly #passes: PassCounts[];
  readonly #shadowMaps: ShadowCounts[];
  readonly #shadowPool: ShadowCounts[] = [];
  /** Live counts per pass index. */
  readonly #drawCalls = new Float64Array(PASS_COUNT);
  readonly #triangles = new Float64Array(PASS_COUNT);
  readonly #materials = new Int32Array(PASS_COUNT);
  readonly #seen: WeakMap<object, number>[] = [];
  readonly #slots: ShadowSlot[] = [];
  #shadowCount = 0;
  /** Enclosing render calls, innermost last: a pass index, or `-(1 + shadow index)`. */
  #stack = new Int32Array(INITIAL_STACK);
  #depth = 0;
  /** The report window (bumped by `info.reset()`), stamped on materials. */
  #window = 1;
  /** The material of the backend draw running now, or null. */
  #drawMaterial: unknown = null;
  readonly #restore: (() => void)[] = [];

  constructor(renderer: PassCountedRenderer) {
    const passes = {} as Record<RenderPassName, PassCounts>;
    this.#passes = [];
    for (const name of RENDER_PASS_NAMES) {
      const counts: PassCounts = { drawCalls: 0, triangles: 0, materials: 0 };
      passes[name] = counts;
      this.#passes.push(counts);
      this.#seen.push(new WeakMap());
    }
    this.#shadowMaps = [];
    this.report = { passes, shadowMaps: this.#shadowMaps };
    this.#wrap(renderer);
  }

  /** Copies this window's counts into {@link report} (with `FrameStats.update`). Allocation-free once warm. */
  publish(): void {
    for (let i = 0; i < PASS_COUNT; i++) {
      const counts = this.#passes[i];
      counts.drawCalls = this.#drawCalls[i];
      counts.triangles = this.#triangles[i];
      counts.materials = this.#materials[i];
    }
    const shadowMaps = this.#shadowMaps;
    const count = this.#shadowCount;
    while (this.#shadowPool.length < count) this.#shadowPool.push(newShadowCounts());
    for (let i = 0; i < count; i++) {
      const slot = this.#slots[i];
      const counts = this.#shadowPool[i];
      counts.drawCalls = slot.drawCalls;
      counts.triangles = slot.triangles;
      counts.materials = slot.materials;
      const tagged = counts.tagged;
      tagged.outline = slot.tagged[0];
      tagged.impostor = slot.tagged[1];
      tagged.grass = slot.tagged[2];
      tagged.decal = slot.tagged[3];
      if (shadowMaps[i] !== counts) shadowMaps[i] = counts;
    }
    if (shadowMaps.length !== count) shadowMaps.length = count;
  }

  /** See {@link enterRenderKind}. */
  enter(kind: RenderKind): void {
    this.#push(passIndex(kind));
  }

  /** See {@link leaveRenderKind}. */
  leave(): void {
    if (this.#depth > 0) this.#depth--;
  }

  /** Removes every wrapper (renderer disposal). */
  dispose(): void {
    for (const restore of this.#restore.splice(0).reverse()) restore();
  }

  /** Starts a new window (`info.reset()`). */
  #reset(): void {
    this.#drawCalls.fill(0);
    this.#triangles.fill(0);
    this.#materials.fill(0);
    for (let i = 0; i < this.#shadowCount; i++) {
      const slot = this.#slots[i];
      slot.drawCalls = 0;
      slot.triangles = 0;
      slot.materials = 0;
      slot.tagged.fill(0);
    }
    this.#shadowCount = 0;
    this.#window++;
  }

  /** Enters a render call of `scene`. */
  #beginRender(scene: CountedObject): void {
    const name = scene.name;
    if (name !== undefined && name.startsWith(SHADOW_MAP_PREFIX)) {
      const index = this.#shadowCount++;
      if (index === this.#slots.length) this.#slots.push(newShadowSlot());
      this.#push(-(1 + index));
      return;
    }
    if (this.#depth === 0) {
      this.#push(renderKindOf(scene, -1));
      return;
    }
    const enclosing = this.#stack[this.#depth - 1];
    if (enclosing >= 0) {
      this.#push(renderKindOf(scene, enclosing));
      return;
    }
    // Inside a shadow map, a nested unmarked render stays in it.
    const marked = passIndex(scene.userData?.[RENDER_KIND_KEY] as string | undefined);
    this.#push(marked >= 0 ? marked : enclosing);
  }

  #push(entry: number): void {
    if (this.#depth === this.#stack.length) {
      const grown = new Int32Array(this.#stack.length * 2);
      grown.set(this.#stack);
      this.#stack = grown;
    }
    this.#stack[this.#depth++] = entry;
  }

  /** One draw (`info.update`): `triangles` as three counts them. */
  #count(object: CountedObject, triangles: number): void {
    const material = this.#drawMaterial ?? firstMaterial(object.material);
    const tag = tagIndex(object);
    const top = this.#depth > 0 ? this.#stack[this.#depth - 1] : OTHER;
    if (top < 0) {
      const slot = this.#slots[-(1 + top)];
      slot.drawCalls++;
      slot.triangles += triangles;
      if (tag >= 0) slot.tagged[tag]++;
      if (isObject(material) && slot.seen.get(material) !== this.#window) {
        slot.seen.set(material, this.#window);
        slot.materials++;
      }
      return;
    }
    const pass = tag >= 0 ? TAG_PASSES[tag] : top;
    this.#drawCalls[pass]++;
    this.#triangles[pass] += triangles;
    const seen = this.#seen[pass];
    if (isObject(material) && seen.get(material) !== this.#window) {
      seen.set(material, this.#window);
      this.#materials[pass]++;
    }
  }

  #wrap(renderer: PassCountedRenderer): void {
    // deno-lint-ignore no-this-alias
    const counter = this;
    const info = renderer.info;
    const update = info.update;
    const reset = info.reset;
    info.update = function (object, count, instanceCount) {
      const triangles = object.isMesh === true || object.isSprite === true
        ? instanceCount * (count / 3)
        : 0;
      counter.#count(object, triangles);
      update.call(this, object, count, instanceCount);
    };
    info.reset = function () {
      counter.#reset();
      reset.call(this);
    };
    this.#restore.push(() => {
      info.update = update;
      info.reset = reset;
    });

    const render = renderer.render;
    renderer.render = function (scene, camera) {
      const depth = counter.#depth;
      counter.#beginRender(scene);
      try {
        render.call(this, scene, camera);
      } finally {
        counter.#depth = depth;
      }
    };
    this.#restore.push(() => {
      renderer.render = render;
    });

    const backend = renderer.backend;
    const draw = backend?.draw;
    if (backend !== undefined && typeof draw === "function") {
      backend.draw = function (renderObject, drawInfo) {
        counter.#drawMaterial = renderObject.material ?? null;
        try {
          draw.call(this, renderObject, drawInfo);
        } finally {
          counter.#drawMaterial = null;
        }
      };
      this.#restore.push(() => {
        backend.draw = draw;
      });
    }
  }
}
