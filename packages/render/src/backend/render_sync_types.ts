/**
 * Types of render sync (§7.4, M03 §11): drawn Entities, their slots, the per-Frame input, and the
 * by-name reads of Components render must not import (`feelPose`, U10).
 *
 * @module
 */

import type { ComponentData, Entity, EntityId, EntityWith, Vec3 } from "@toyart/core";
import type { MaterialFamilyId, StyleState } from "@toyart/style";
import type { Mesh as MeshComponent } from "../components/mesh.ts";
import type { ReadabilityRole } from "../components/readability.ts";
import type { MeshShape } from "./geometry_cache.ts";
import type { QualitySettings } from "../quality.ts";
import type { CameraPhysics } from "../render_plugin.ts";
import type { ToyMaterialEntry } from "./materials/toy_materials.ts";
import type { ToySharedUniforms } from "./materials/toy_uniforms.ts";
import type { StyleUniformsApi } from "./seams.ts";
import type { Mesh, Object3D } from "./three_types.ts";

/** `mesh` Component data. */
export type MeshData = ComponentData<typeof MeshComponent>;
/** The `mesh.layer` values. */
export type MeshLayer = MeshData["layer"];
/** An Entity render sync draws. */
export type MeshEntity = EntityWith<"transform" | "mesh">;

/** The `feelPose` fields render reads (animation's derived Component, read by name, U10). */
export interface FeelPoseView {
  readonly position: Readonly<Vec3>;
  readonly rotationDeg: Readonly<Vec3>;
  readonly scale: Readonly<Vec3>;
  readonly pivot: "base" | "center";
}

/** An Entity's `feelPose`, read by Component name (render never imports `@toyart/animation`). */
export function feelPoseOf(entity: Entity): FeelPoseView | undefined {
  return (entity as unknown as { readonly feelPose?: FeelPoseView }).feelPose;
}

/**
 * What blob shadows, culling and camera follow read of any drawn slot: a `mesh` slot or a glTF
 * `model` slot (M04 §12.1).
 */
export interface DrawnSlot {
  readonly id: EntityId;
  /** The drawn object (a model slot's root group); culling writes its `visible`. */
  readonly object: Object3D;
  /** Interpolated World Position of the transform (float64, without the visual offsets). */
  readonly worldPosition: Vec3;
  role: ReadabilityRole;
  blobShadow: "auto" | "on" | "off";
  layer: MeshLayer;
  hidden: boolean;
  /** World Y of the bottom of the interpolated visual pose (blob shadow height). */
  baseY: number;
  /** Footprint width along X and Z, meters. */
  footprintX: number;
  footprintZ: number;
  /** Cached ground height under the Entity for its blob shadow; NaN until known. */
  groundY: number;
  /** Since M21 (§8.2): the interpolated feel pose scale (blob size and squash). */
  feelX: number;
  feelY: number;
  feelZ: number;
  /** Since M21 (§8.2): the drawn Entity (its `contactShadow` and `rigidBody` are read by name). */
  readonly entity: Entity;
}

/** Derived render state of one drawn Entity. */
export interface MeshSlot extends DrawnSlot {
  readonly id: EntityId;
  readonly entity: MeshEntity;
  readonly object: Mesh;
  /** Previous and current Tick state (layout in `mesh_snapshot.ts`). */
  readonly snapshot: Float64Array;
  /** Interpolated World Position of the transform (float64, without the visual offsets). */
  readonly worldPosition: Vec3;
  /** Index in the dense slot array. */
  index: number;
  shape: MeshShape;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  cornerRadius: number;
  /** The material key inputs last applied (from mesh, readability, styleOverride, parallaxLayer). */
  color: string;
  family: MaterialFamilyId;
  role: ReadabilityRole;
  outline: "auto" | "always" | "never";
  rimScale: number;
  parallaxLayer: number;
  blobShadow: "auto" | "on" | "off";
  /** The toy material the object draws with. */
  materialEntry: ToyMaterialEntry | undefined;
  layer: MeshLayer;
  hidden: boolean;
  /** World Y of the bottom of the interpolated visual pose (blob shadow height). */
  baseY: number;
  /** Footprint width along X and Z: `size × transform.scale`, meters. */
  footprintX: number;
  footprintZ: number;
  /** Cached ground height under the Entity for its blob shadow; NaN until known. */
  groundY: number;
}

/** Inputs of one `render.sync` (and `render.lights`) run; the backend refills one object per Frame. */
export interface SyncFrame {
  /** The `style` Resource (version, layoutVersion, Palette Vector); never read `.preset` per Frame. */
  readonly style: StyleState;
  /** This Frame's interpolated style (after `render.style` uploaded it). */
  readonly uniforms: StyleUniformsApi;
  readonly alpha: number;
  /** Ticks completed so far (time.tick); unchanged since the last sync = a Frame with 0 Ticks. */
  readonly tick: number;
  readonly origin: Readonly<Vec3>;
  /** The camera aim point (float64 World Position): light pool order, shadow fit. */
  readonly aim: Readonly<Vec3>;
  /** The Used Camera's yaw, degrees (camera-space key and back lights). */
  readonly cameraYawDeg: number;
  /** Half the larger visible ground extent at the current zoom (shadow camera fit). */
  readonly visibleHalfExtent: number;
}

/** Options of `RenderSync`. */
export interface RenderSyncOptions {
  /** The backend's shared toy uniforms (blob shadows draw in `palette.ink`). */
  readonly shared: ToySharedUniforms;
  /** The Quality Preset at start (hull roles, floor channel). */
  readonly quality: QualitySettings;
  /** Ground heights for blob shadows; without it each blob sits at its object's base. */
  readonly cameraPhysics?: CameraPhysics;
}
