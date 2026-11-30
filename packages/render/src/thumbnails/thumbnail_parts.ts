/**
 * What a thumbnail draws (M08 contract §14.3), as plain data: the drawable parts of a mesh Asset or
 * a Prefab with their poses relative to the thumbnail's root. Pure (documents come through a
 * loader), so the resolution is tested without a GPU; `thumbnail.ts` turns parts into derived
 * three.js objects.
 *
 * Render does not import `@toyart/world`, so Prefabs are read here directly from their documents
 * (M04 §7.1) with the rules a picture needs:
 *
 * - entries reach the root through `parent` (`position = P.position + P.rotation · (P.scale ⊙
 *   L.position)`, `rotation = P.rotation · L.rotation`, `scale = P.scale ⊙ L.scale`); a parentless
 *   entry uses its `transform`;
 * - an entry with `$prefab` draws that Prefab's parts at the entry's pose, its own Components and
 *   `$overrides` merged onto the nested entries (by child path);
 * - a Prefab Variant (`base`) draws its base with the patch entries merged by id and its `$add`
 *   entries added;
 * - `mesh` and `model` entries are drawn (`model` wins, M04 §12.1); everything else (Paper Cutouts,
 *   lights, particles) is left out of the picture.
 *
 * @module
 */

import { type Quat, quat, type Vec3, vec3 } from "@toyart/core";

/** One drawn part of a thumbnail. */
export interface ThumbnailPart {
  /** `mesh` (a toy shape) or `model` (a glTF mesh Asset). */
  readonly kind: "mesh" | "model";
  /** The entry's Component data as written (partial; defaults are filled when it is built). */
  readonly components: Readonly<Record<string, unknown>>;
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

/** One entity entry of a Prefab document (the keys this module reads). */
interface Entry {
  readonly id: string;
  readonly $prefab?: string;
  readonly $add?: true;
  readonly $overrides?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly [component: string]: unknown;
}

/** The Prefab document keys this module reads. */
export interface ThumbnailPrefabDocument {
  readonly id: string;
  readonly base?: string;
  readonly entities: readonly Readonly<Record<string, unknown>>[];
}

/** Loads a Prefab document by Asset ID (the Asset registry's `document`). */
export type PrefabLoader = (id: string) => Promise<ThumbnailPrefabDocument>;

/** Deepest Prefab nesting followed (a cycle stops here instead of recursing forever). */
const MAX_DEPTH = 8;
/** Keys of an entry that are not Components. */
const RESERVED = new Set(["id", "$prefab", "$add", "$overrides"]);

interface Pose {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

const IDENTITY_POSE: Pose = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  scale: { x: 1, y: 1, z: 1 },
};

/** True for a plain object (not an array, not null). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `patch` merged into a copy of `base`: objects field-wise, everything else replaced. */
export function mergePatch(
  base: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const previous = out[key];
    if (value === null) delete out[key];
    else if (isRecord(value) && isRecord(previous)) out[key] = mergePatch(previous, value);
    else out[key] = value;
  }
  return out;
}

/** A Vec3 field of `value` (missing coordinates from `fallback`). */
function vec3Of(value: unknown, fallback: Readonly<Vec3>): Vec3 {
  const v = isRecord(value) ? value : {};
  return {
    x: typeof v.x === "number" ? v.x : fallback.x,
    y: typeof v.y === "number" ? v.y : fallback.y,
    z: typeof v.z === "number" ? v.z : fallback.z,
  };
}

/** A Quat field of `value` (identity when missing). */
function quatOf(value: unknown): Quat {
  const q = isRecord(value) ? value : {};
  return {
    x: typeof q.x === "number" ? q.x : 0,
    y: typeof q.y === "number" ? q.y : 0,
    z: typeof q.z === "number" ? q.z : 0,
    w: typeof q.w === "number" ? q.w : 1,
  };
}

/** `parent` composed with local offsets (the hierarchy rule of the module doc). */
export function composePose(parent: Pose, local: Pose): Pose {
  const scaled = {
    x: parent.scale.x * local.position.x,
    y: parent.scale.y * local.position.y,
    z: parent.scale.z * local.position.z,
  };
  const position = vec3.add(
    vec3.create(),
    parent.position,
    vec3.applyQuat(vec3.create(), scaled, parent.rotation),
  );
  return {
    position,
    rotation: quat.multiply(quat.identity(), parent.rotation, local.rotation),
    scale: {
      x: parent.scale.x * local.scale.x,
      y: parent.scale.y * local.scale.y,
      z: parent.scale.z * local.scale.z,
    },
  };
}

/** The Component keys of an entry (without the reserved keys). */
function componentsOf(entry: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) if (!RESERVED.has(key)) out[key] = value;
  return out;
}

/** The entries of `document` after applying its base chain (Prefab Variants). */
async function effectiveEntries(
  document: ThumbnailPrefabDocument,
  load: PrefabLoader,
  depth: number,
): Promise<Entry[]> {
  const own = document.entities as readonly Entry[];
  if (document.base === undefined || depth >= MAX_DEPTH) return [...own];
  const base = await effectiveEntries(await load(document.base), load, depth + 1);
  const byId = new Map(base.map((entry) => [entry.id, entry] as const));
  for (const patch of own) {
    const previous = byId.get(patch.id);
    if (patch.$add === true || previous === undefined) {
      byId.set(patch.id, patch);
    } else {
      byId.set(patch.id, mergePatch(previous, patch) as unknown as Entry);
    }
  }
  return [...byId.values()];
}

/** The drawn parts of one Prefab document at `pose`, with `overrides` by child path. */
async function prefabParts(
  document: ThumbnailPrefabDocument,
  load: PrefabLoader,
  pose: Pose,
  rootPatch: Readonly<Record<string, unknown>>,
  overrides: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  depth: number,
  out: ThumbnailPart[],
): Promise<void> {
  const entries = await effectiveEntries(document, load, depth);
  const byId = new Map(entries.map((entry) => [entry.id, entry] as const));
  const poses = new Map<string, Pose>();
  const poseOf = (entry: Entry, visiting: Set<string>): Pose => {
    const known = poses.get(entry.id);
    if (known !== undefined) return known;
    const components = entry.id === "root" ? mergePatch(componentsOf(entry), rootPatch) : entry;
    const parent = components.parent;
    let result: Pose;
    const parentEntry = isRecord(parent) && typeof parent.entity === "string"
      ? byId.get(parent.entity)
      : undefined;
    if (isRecord(parent) && parentEntry !== undefined && !visiting.has(entry.id)) {
      visiting.add(entry.id);
      result = composePose(poseOf(parentEntry, visiting), {
        position: vec3Of(parent.position, IDENTITY_POSE.position),
        rotation: quatOf(parent.rotation),
        scale: vec3Of(parent.scale, IDENTITY_POSE.scale),
      });
    } else {
      const transform = isRecord(components.transform) ? components.transform : {};
      result = composePose(pose, {
        position: vec3Of(transform.position, IDENTITY_POSE.position),
        rotation: quatOf(transform.rotation),
        scale: vec3Of(transform.scale, IDENTITY_POSE.scale),
      });
    }
    poses.set(entry.id, result);
    return result;
  };
  for (const entry of entries) {
    const entryPose = poseOf(entry, new Set());
    let components = componentsOf(entry);
    if (entry.id === "root") components = mergePatch(components, rootPatch);
    const patch = overrides[entry.id];
    if (patch !== undefined) components = mergePatch(components, patch);
    if (entry.$prefab !== undefined) {
      if (depth + 1 >= MAX_DEPTH) continue;
      const nested = await load(entry.$prefab);
      // The instance's own Components patch the nested root; its pose already includes them.
      const { transform: _transform, parent: _parent, ...rootComponents } = components;
      const nestedOverrides: Record<string, Readonly<Record<string, unknown>>> = {
        ...(entry.$overrides ?? {}),
      };
      for (const [path, value] of Object.entries(overrides)) {
        const prefix = `${entry.id}/`;
        if (path.startsWith(prefix)) nestedOverrides[path.slice(prefix.length)] = value;
      }
      await prefabParts(
        nested,
        load,
        entryPose,
        rootComponents,
        nestedOverrides,
        depth + 1,
        out,
      );
      continue;
    }
    pushPart(components, entryPose, out);
  }
}

/** Appends the part of an entry with a `model` or `mesh` Component (model wins). */
function pushPart(
  components: Readonly<Record<string, unknown>>,
  pose: Pose,
  out: ThumbnailPart[],
): void {
  const kind = isRecord(components.model) ? "model" : isRecord(components.mesh) ? "mesh" : null;
  if (kind === null) return;
  out.push({
    kind,
    components,
    position: pose.position,
    rotation: pose.rotation,
    scale: pose.scale,
  });
}

/** The parts of a thumbnail target (see the module doc). */
export async function thumbnailParts(
  target: { readonly mesh: string } | { readonly prefab: string },
  load: PrefabLoader,
): Promise<ThumbnailPart[]> {
  if ("mesh" in target) {
    return [{
      kind: "model",
      components: { model: { asset: target.mesh } },
      position: { ...IDENTITY_POSE.position },
      rotation: { ...IDENTITY_POSE.rotation },
      scale: { ...IDENTITY_POSE.scale },
    }];
  }
  const out: ThumbnailPart[] = [];
  await prefabParts(await load(target.prefab), load, IDENTITY_POSE, {}, {}, 0, out);
  return out;
}
