/**
 * The types and pure helpers of the per-pass draw counter (PERF-17, M24 contract §4.2): what the
 * counter reads of three.js objects and renderers, pass and tag indices, the kind of a render call
 * and the live and published shadow-map counts. The counter itself is `render_pass_counter.ts`.
 *
 * @module
 */

import { RENDER_PASS_NAMES, type RenderPassName, type RenderPassTag } from "../../render_passes.ts";
import { RENDER_KIND_KEY, RENDER_PASS_TAG_KEY } from "./render_pass_tags.ts";

/** What the counter reads of a drawn object (a three.js `Object3D`). */
export interface CountedObject {
  readonly isMesh?: boolean;
  readonly isSprite?: boolean;
  readonly isQuadMesh?: boolean;
  readonly name?: string;
  readonly material?: unknown;
  readonly userData?: Record<string, unknown>;
}

/** The three 0.187 `Info` members the counter wraps. */
export interface CountedInfo {
  update(object: CountedObject, count: number, instanceCount: number): void;
  reset(): void;
}

/** The renderer members the counter wraps (three 0.187 `Renderer`, `backend.draw` private). */
export interface PassCountedRenderer {
  readonly info: CountedInfo;
  render(scene: CountedObject, camera: unknown): void;
  readonly backend?: { draw?(renderObject: { readonly material?: unknown }, info: unknown): void };
}

/** The scene kinds a render call can have (the non-tag passes of §4.2 step 3). */
export type RenderKind = Exclude<RenderPassName, RenderPassTag>;

/** One pass of the published report (mutable inside the counter only). */
export interface PassCounts {
  drawCalls: number;
  triangles: number;
  materials: number;
}

/** One shadow map of the published report. */
export interface ShadowCounts extends PassCounts {
  readonly tagged: Record<RenderPassTag, number>;
}

/** The tags in index order (the index {@link tagIndex} returns; a shadow map's `tagged` slots). */
const TAGS: readonly RenderPassTag[] = ["outline", "impostor", "grass", "decal"];
/** The pass index of each tag. */
export const TAG_PASSES: readonly number[] = TAGS.map((tag) => RENDER_PASS_NAMES.indexOf(tag));
/** The number of passes (pass indices are `0 .. PASS_COUNT - 1`). */
export const PASS_COUNT = RENDER_PASS_NAMES.length;
/** The pass index of `other`: draws outside any render call, or of an unknown kind. */
export const OTHER = RENDER_PASS_NAMES.indexOf("other");
const POST = RENDER_PASS_NAMES.indexOf("post");
/** The pass stack's first capacity (it doubles when render calls nest deeper). */
export const INITIAL_STACK = 16;
/** How three 0.187's `ShadowNode.renderShadow` names the scene of a shadow-map render. */
export const SHADOW_MAP_PREFIX = "Shadow Map";

/** The pass index of a pass name. */
export function passIndex(name: string | undefined): number {
  return name === undefined ? -1 : RENDER_PASS_NAMES.indexOf(name as RenderPassName);
}

/** The tag index (0-3) of an object's pass tag, or -1. */
export function tagIndex(object: CountedObject): number {
  const tag = object.userData?.[RENDER_PASS_TAG_KEY];
  if (tag === undefined) return -1;
  return TAGS.indexOf(tag as RenderPassTag);
}

/**
 * The kind a render call of `scene` has: its `userData.toyRenderKind`, else the kind of the
 * enclosing render call (`enclosing`, -1 at the top), else `post` for a `QuadMesh`, else `other`.
 * Returns a pass index.
 */
export function renderKindOf(scene: CountedObject, enclosing: number): number {
  const marked = passIndex(scene.userData?.[RENDER_KIND_KEY] as string | undefined);
  if (marked >= 0) return marked;
  if (enclosing >= 0) return enclosing;
  return scene.isQuadMesh === true ? POST : OTHER;
}

/** Live counts of one shadow map, plus its material stamps. */
export interface ShadowSlot {
  drawCalls: number;
  triangles: number;
  materials: number;
  readonly tagged: Int32Array;
  readonly seen: WeakMap<object, number>;
}

export function newShadowSlot(): ShadowSlot {
  return {
    drawCalls: 0,
    triangles: 0,
    materials: 0,
    tagged: new Int32Array(4),
    seen: new WeakMap(),
  };
}

export function newShadowCounts(): ShadowCounts {
  return {
    drawCalls: 0,
    triangles: 0,
    materials: 0,
    tagged: { outline: 0, impostor: 0, grass: 0, decal: 0 },
  };
}

export function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/** An object's material, or the first of a material array. */
export function firstMaterial(material: unknown): unknown {
  return Array.isArray(material) ? material[0] : material;
}
