/**
 * Types of glTF model slots (REN-28, M04 §12.1): the derived render state of one `transform` +
 * `model` Entity, and its style inputs. A slot is in one of three states: `loading` (only the blob
 * shadow, sized from the manifest bounds), `ready` (the model instance) or `placeholder` (the
 * checker toy block of a missing or failed Asset).
 *
 * @module
 */

import type { AssetHandle } from "@toyart/assets";
import {
  type ComponentData,
  type Entity,
  type EntityId,
  type EntityWith,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import { MATERIAL_FAMILIES, type MaterialFamilyId } from "@toyart/style";
import "../../components.ts";
import type { Model } from "../../components/model.ts";
import type { ReadabilityRole } from "../../components/readability.ts";
import type { DrawnSlot } from "../render_sync_types.ts";
import type { PoseSnapshot } from "../skinning/pose_snapshot.ts";
import type { SlotPivot } from "../slot_pose.ts";
import type { Object3D, ThreeModule } from "../three_types.ts";
import { CURRENT, PREVIOUS, STATE, writePoseState } from "../mesh_snapshot.ts";
import type { ModelBounds } from "./bind_position.ts";
import type { ModelInstance } from "./model_instance.ts";
import type { Placeholder } from "./placeholder.ts";

/** `model` Component data. */
export type ModelData = ComponentData<typeof Model>;
/** An Entity a model slot draws. */
export type ModelEntity = EntityWith<"transform" | "model">;
/** Where a model slot is. */
export type ModelSlotState = "loading" | "ready" | "placeholder";

/** The style inputs of a model slot (see {@link readModelStyle}). */
export interface ModelStyle {
  /** `styleOverride.family`, else `model.family`; null = each material's own family. */
  family: MaterialFamilyId | null;
  /** `styleOverride.tint`, else `model.color`; null = each material's own color. */
  color: string | null;
  role: ReadabilityRole;
  /** True when the Entity has `readability` (the placeholder outline uses `hazard` otherwise). */
  ownRole: boolean;
  outline: "auto" | "always" | "never";
  rimScale: number;
  parallaxLayer: number;
  blobShadow: "auto" | "on" | "off";
  castShadow: boolean;
  receiveShadow: boolean;
}

/** What `render.skinning` reads of a compiled Animation Graph (the animation seam, by name). */
export interface CompiledGraphView {
  readonly id: string;
  readonly clipNames: readonly string[];
  readonly morphNames: readonly string[];
  readonly layerMasks: readonly (readonly string[] | null)[];
  readonly layerAdditive: readonly boolean[];
}

/** Mutable feel pivots of a model slot (from its bounds). */
export type MutablePivot = { -readonly [K in keyof SlotPivot]: SlotPivot[K] };

/** Derived render state of one drawn `model` Entity. */
export interface ModelSlot extends DrawnSlot {
  readonly id: EntityId;
  readonly entity: ModelEntity;
  /** The root group: placed by render sync; holds the instance or the placeholder. */
  readonly object: Object3D;
  /** Previous and current Tick state (layout in `mesh_snapshot.ts`, offset = `model.offset`). */
  readonly snapshot: Float64Array;
  index: number;
  state: ModelSlotState;
  /** The `model.asset` and `model.texture` the handles belong to. */
  assetId: string;
  textureId: string | null;
  handle: AssetHandle<unknown> | null;
  /** Handle version the drawn instance was built from (-1: none). */
  handleVersion: number;
  textureHandle: AssetHandle<unknown> | null;
  textureVersion: number;
  instance: ModelInstance | null;
  placeholder: Placeholder | null;
  /** Bounds in model-root meters (manifest, else the loaded Asset, else the 0.6 m block). */
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly pivot: MutablePivot;
  /** The style inputs last applied. */
  readonly style: ModelStyle;
  /** TAE7004 was logged for the current `assetId`. */
  reportedMissing: boolean;
  /** Copies of `animatorPose.stepFps`, `holdTransform`, `steppedAtTick` (stop-motion, §12.6). */
  stepFps: number;
  holdTransform: boolean;
  steppedAtTick: number;
  /** The step Tick whose transform the snapshot shows (held transforms). */
  shownStepTick: number;
  /** Pose sampler slot (-1: not bound). */
  samplerSlot: number;
  graph: CompiledGraphView | null;
  poseSnapshot: PoseSnapshot | null;
}

/** A fresh style record (an Entity's inputs when given). */
export function readModelStyle(entity: Entity | undefined, out?: ModelStyle): ModelStyle {
  const target: ModelStyle = out ?? {
    family: null,
    color: null,
    role: "environment",
    ownRole: false,
    outline: "auto",
    rimScale: 1,
    parallaxLayer: -1,
    blobShadow: "auto",
    castShadow: true,
    receiveShadow: true,
  };
  if (entity === undefined) return target;
  const model = entity.model;
  const override = entity.styleOverride;
  const readability = entity.readability;
  target.family = override?.family ?? model?.family ?? null;
  target.color = override?.tint ?? model?.color ?? null;
  target.role = readability?.role ?? "environment";
  target.ownRole = readability !== undefined;
  target.blobShadow = readability?.blobShadow ?? "auto";
  target.outline = override?.outline ?? "auto";
  target.rimScale = override?.rimScale ?? 1;
  target.parallaxLayer = entity.parallaxLayer?.layer ?? -1;
  target.castShadow = model?.castShadow ?? true;
  target.receiveShadow = model?.receiveShadow ?? true;
  return target;
}

/** True when an input of the materials or hulls differs (blob shadow and shadows excluded). */
export function modelStyleChanged(
  applied: Readonly<ModelStyle>,
  next: Readonly<ModelStyle>,
): boolean {
  return applied.family !== next.family || applied.color !== next.color ||
    applied.role !== next.role || applied.ownRole !== next.ownRole ||
    applied.outline !== next.outline || applied.rimScale !== next.rimScale ||
    applied.parallaxLayer !== next.parallaxLayer;
}

/** Copies every field of `from` into `to`. */
export function copyModelStyle(to: ModelStyle, from: Readonly<ModelStyle>): void {
  to.family = from.family;
  to.color = from.color;
  to.role = from.role;
  to.ownRole = from.ownRole;
  to.outline = from.outline;
  to.rimScale = from.rimScale;
  to.parallaxLayer = from.parallaxLayer;
  to.blobShadow = from.blobShadow;
  to.castShadow = from.castShadow;
  to.receiveShadow = from.receiveShadow;
}

/** A manifest material family as a Material Family (unknown names fall back to `vinyl`). */
export function materialFamilyOf(name: string | undefined): MaterialFamilyId {
  return (MATERIAL_FAMILIES as readonly string[]).includes(name ?? "")
    ? name as MaterialFamilyId
    : "vinyl";
}

/** A new model slot for `entity` at `index` of the slot array (state `loading`, no handles yet). */
export function createModelSlot(
  three: ThreeModule,
  world: World,
  entity: ModelEntity,
  index: number,
): ModelSlot {
  const root = new three.Group();
  root.name = `entity:${entity.id}`;
  root.userData.entityId = entity.id;
  const snapshot = new Float64Array(2 * STATE);
  writePoseState(snapshot, PREVIOUS, entity, entity.model.offset);
  writePoseState(snapshot, CURRENT, entity, entity.model.offset);
  const style = readModelStyle(entity);
  const slot: ModelSlot = {
    id: entity.id,
    entity,
    object: root,
    snapshot,
    worldPosition: vec3.copy(vec3.create(), entity.transform.position),
    index,
    state: "loading",
    assetId: "",
    textureId: null,
    handle: null,
    handleVersion: -1,
    textureHandle: null,
    textureVersion: -1,
    instance: null,
    placeholder: null,
    bounds: { min: vec3.create(), max: vec3.create() },
    pivot: { baseX: 0, baseY: 0, baseZ: 0, centerX: 0, centerY: 0, centerZ: 0, bottomY: 0 },
    style,
    reportedMissing: false,
    stepFps: 0,
    holdTransform: false,
    steppedAtTick: -1,
    shownStepTick: -1,
    samplerSlot: -1,
    graph: null,
    poseSnapshot: null,
    role: style.role,
    blobShadow: style.blobShadow,
    layer: entity.model.layer,
    hidden: world.has(entity, "hidden"),
    baseY: entity.transform.position.y,
    footprintX: 0,
    footprintZ: 0,
    groundY: Number.NaN,
    feelX: 1,
    feelY: 1,
    feelZ: 1,
  };
  return slot;
}

/** Sets a slot's bounds and the feel pivots derived from them (floor and center of the bounds). */
export function setModelSlotBounds(slot: ModelSlot, bounds: ModelBounds): void {
  vec3.copy(slot.bounds.min, bounds.min);
  vec3.copy(slot.bounds.max, bounds.max);
  const { min, max } = slot.bounds;
  const pivot = slot.pivot;
  pivot.centerX = (min.x + max.x) / 2;
  pivot.centerY = (min.y + max.y) / 2;
  pivot.centerZ = (min.z + max.z) / 2;
  pivot.baseX = pivot.centerX;
  pivot.baseY = min.y;
  pivot.baseZ = pivot.centerZ;
  pivot.bottomY = min.y;
}
