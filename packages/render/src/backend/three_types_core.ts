/**
 * Types for the part of three.js 0.187 (`three/webgpu`) that the render backend uses: math, scene graph, geometry, lights, the renderer and the module.
 * Split from `three_types.ts` (which re-exports every file) without changes.
 *
 * three.js ships no TypeScript types and the repository pins no `@types/three`, so a dynamic
 * `import("three/webgpu")` is untyped. These files describe exactly the members the backend
 * touches, checked against the installed sources. Everything here is type-only: importing it never
 * loads three.js, so the static import graph stays three-free (invariant 8).
 *
 * @module
 */

import type { PostNode, PostTsl, ThreeModulePostMembers } from "./three_types_post.ts";
import type {
  RenderTarget,
  WebGPURenderer,
  WebGPURendererParameters,
} from "./three_types_renderer.ts";

export type * from "./three_types_renderer.ts";
import type {
  LightingModel,
  LineBasicNodeMaterial,
  Material,
  MeshStandardNodeMaterial,
  SpriteMaterial,
  Texture,
  Tsl,
} from "./three_types_materials.ts";

// ---------------------------------------------------------------------------------------------
// Math

/** `THREE.Vector2`. */
export interface Vector2 {
  x: number;
  y: number;
}

/** `THREE.Vector3`. Structurally a core `Vec3`, so core math helpers work on it. */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): Vector3;
}

/** `THREE.Quaternion`. Structurally a core `Quat`. */
export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
  set(x: number, y: number, z: number, w: number): Quaternion;
}

/** `THREE.Color` (linear working color space). */
export interface Color {
  r: number;
  g: number;
  b: number;
  /** Parses an sRGB "#RRGGBB" string into linear components. */
  setStyle(style: string): Color;
  set(value: string | number | Color): Color;
  copy(color: Color): Color;
}

/** `THREE.Matrix4` (column-major `elements`). */
export interface Matrix4 {
  readonly elements: ArrayLike<number>;
}

/** `THREE.Layers`. */
export interface Layers {
  set(channel: number): void;
}

// ---------------------------------------------------------------------------------------------
// Scene graph

/** `THREE.Object3D`. */
export interface Object3D {
  readonly isObject3D: true;
  name: string;
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly scale: Vector3;
  readonly up: Vector3;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  frustumCulled: boolean;
  renderOrder: number;
  matrixAutoUpdate: boolean;
  readonly layers: Layers;
  readonly children: Object3D[];
  readonly userData: Record<string, unknown>;
  /** Object to world; current after `updateMatrixWorld()`. */
  readonly matrixWorld: Matrix4;
  add(...objects: Object3D[]): this;
  remove(...objects: Object3D[]): this;
  lookAt(x: number, y: number, z: number): void;
  rotateZ(angle: number): this;
  updateMatrixWorld(force?: boolean): void;
  removeFromParent(): this;
}

/** `THREE.Scene`. */
export interface Scene extends Object3D {
  background: Color | null;
  /** The sky node (M03 §7.5): set once per renderer, rebuilt only on Quality switches. */
  backgroundNode: PostNode | null;
  /** The fog node (M03 §7.6): set once per renderer, never replaced. */
  fogNode: PostNode | null;
}

/** `THREE.PerspectiveCamera`. */
export interface PerspectiveCamera extends Object3D {
  fov: number;
  aspect: number;
  near: number;
  far: number;
  readonly projectionMatrix: Matrix4;
  /** World to camera; current after `updateMatrixWorld()`. */
  readonly matrixWorldInverse: Matrix4;
  updateProjectionMatrix(): void;
}

/** `THREE.OrthographicCamera` (shadow cameras; since M08 the editor's orthographic views). */
export interface OrthographicCamera extends Object3D {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  readonly projectionMatrix: Matrix4;
  /** World to camera; current after `updateMatrixWorld()`. */
  readonly matrixWorldInverse: Matrix4;
  updateProjectionMatrix(): void;
}

/** One `THREE.Raycaster` hit (the members picking reads). */
export interface Intersection {
  readonly distance: number;
  /** Origin-relative hit point. */
  readonly point: Vector3;
  /** The hit triangle's normal in the object's local space (null for points and lines). */
  readonly face?: { readonly normal: Vector3 } | null;
  readonly object: Object3D;
  /** The hit instance of an `InstancedMesh` (M23 §4.1, Owner Batch picking); absent otherwise. */
  readonly instanceId?: number;
}

/** `THREE.Raycaster` (CPU picking, M08 §6.1). */
export interface Raycaster {
  near: number;
  far: number;
  readonly ray: {
    readonly origin: Vector3;
    readonly direction: Vector3;
  };
  intersectObject(object: Object3D, recursive?: boolean, out?: Intersection[]): Intersection[];
}

/** `THREE.Mesh`. */
export interface Mesh extends Object3D {
  geometry: BufferGeometry;
  material: Material;
}

/** `THREE.LineSegments`. */
export interface LineSegments extends Object3D {
  geometry: BufferGeometry;
  material: Material;
}

/** `THREE.Sprite`. */
export interface Sprite extends Object3D {
  material: SpriteMaterial;
  center: Vector2;
}

// ---------------------------------------------------------------------------------------------
// Geometry

/** `THREE.BufferAttribute` / `Float32BufferAttribute`. */
export interface BufferAttribute {
  readonly array: Float32Array;
  readonly count: number;
  needsUpdate: boolean;
  setUsage(usage: number): this;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
  setXYZ(index: number, x: number, y: number, z: number): this;
  /** Upload only `count` array elements from `start` at the next `needsUpdate`. */
  addUpdateRange(start: number, count: number): void;
  clearUpdateRanges(): void;
}

/** Axis-aligned bounding box of a geometry. */
export interface Box3 {
  readonly min: Vector3;
  readonly max: Vector3;
}

/** `THREE.BufferGeometry`. */
export interface BufferGeometry {
  boundingBox: Box3 | null;
  getAttribute(name: "position" | "normal" | "uv" | "color"): BufferAttribute;
  setAttribute(name: string, attribute: BufferAttribute): this;
  setDrawRange(start: number, count: number): void;
  computeBoundingBox(): void;
  computeBoundingSphere(): void;
  translate(x: number, y: number, z: number): this;
  scale(x: number, y: number, z: number): this;
  rotateX(angle: number): this;
  dispose(): void;
}

// ---------------------------------------------------------------------------------------------
// Lights

/** Shadow settings of a light. */
export interface LightShadow<C extends Object3D = OrthographicCamera | PerspectiveCamera> {
  bias: number;
  normalBias: number;
  radius: number;
  readonly mapSize: Vector2;
  readonly camera: C;
  /** Disposes the shadow map so a new `mapSize` takes effect. */
  dispose(): void;
}

/** `THREE.Light` and its subclasses (the members the backend uses). */
export interface Light extends Object3D {
  readonly color: Color;
  intensity: number;
  readonly shadow: LightShadow;
  /** Frees the light's GPU state, its shadow map render target included. */
  dispose(): void;
}

/** `THREE.DirectionalLight`. */
export interface DirectionalLight extends Light {
  readonly isDirectionalLight: true;
  readonly shadow: LightShadow<OrthographicCamera>;
  target: Object3D;
}

/** `THREE.HemisphereLight`. */
export interface HemisphereLight extends Light {
  readonly groundColor: Color;
}

/** `THREE.PointLight`. */
export interface PointLight extends Light {
  distance: number;
  decay: number;
}

/** `THREE.SpotLight`. */
export interface SpotLight extends PointLight {
  angle: number;
  penumbra: number;
  target: Object3D;
}

// ---------------------------------------------------------------------------------------------
// Module

/** The `three/webgpu` module: constructors and constants the backend uses. */
export interface ThreeModule extends ThreeModulePostMembers {
  readonly REVISION: string;
  readonly TSL: Tsl & PostTsl;
  readonly WebGPURenderer: new (parameters: WebGPURendererParameters) => WebGPURenderer;
  readonly Scene: new () => Scene;
  readonly Group: new () => Object3D;
  readonly Object3D: new () => Object3D;
  readonly PerspectiveCamera: new (
    fov: number,
    aspect: number,
    near: number,
    far: number,
  ) => PerspectiveCamera;
  readonly OrthographicCamera: new (
    left: number,
    right: number,
    top: number,
    bottom: number,
    near: number,
    far: number,
  ) => OrthographicCamera;
  readonly Raycaster: new () => Raycaster;
  readonly Mesh: new (geometry: BufferGeometry, material: Material) => Mesh;
  readonly LineSegments: new (geometry: BufferGeometry, material: Material) => LineSegments;
  readonly Sprite: new (material: SpriteMaterial) => Sprite;
  readonly Color: new (style?: string) => Color;
  readonly Vector2: new (x?: number, y?: number) => Vector2;
  readonly BufferGeometry: new () => BufferGeometry;
  readonly Float32BufferAttribute: new (
    array: Float32Array | number[],
    itemSize: number,
  ) => BufferAttribute;
  readonly BoxGeometry: new (
    width: number,
    height: number,
    depth: number,
    widthSegments?: number,
    heightSegments?: number,
    depthSegments?: number,
  ) => BufferGeometry;
  readonly SphereGeometry: new (
    radius: number,
    widthSegments: number,
    heightSegments: number,
  ) => BufferGeometry;
  readonly CylinderGeometry: new (
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
  ) => BufferGeometry;
  readonly CapsuleGeometry: new (
    radius: number,
    height: number,
    capSegments: number,
    radialSegments: number,
  ) => BufferGeometry;
  readonly TorusGeometry: new (
    radius: number,
    tube: number,
    radialSegments: number,
    tubularSegments: number,
  ) => BufferGeometry;
  readonly LatheGeometry: new (points: Vector2[], segments: number) => BufferGeometry;
  readonly MeshStandardNodeMaterial: new () => MeshStandardNodeMaterial;
  readonly LineBasicNodeMaterial: new () => LineBasicNodeMaterial;
  readonly SpriteNodeMaterial: new () => SpriteMaterial;
  readonly CanvasTexture: new (canvas: HTMLCanvasElement | OffscreenCanvas) => Texture;
  readonly LightingModel: new () => LightingModel;
  readonly DirectionalLight: new (color?: Color, intensity?: number) => DirectionalLight;
  readonly HemisphereLight: new (
    sky?: Color,
    ground?: Color,
    intensity?: number,
  ) => HemisphereLight;
  readonly AmbientLight: new (color?: Color, intensity?: number) => Light;
  readonly PointLight: new (color?: Color, intensity?: number) => PointLight;
  readonly SpotLight: new (color?: Color, intensity?: number) => SpotLight;
  readonly RenderTarget: new (width: number, height: number) => RenderTarget;
  readonly NeutralToneMapping: number;
  readonly PCFShadowMap: number;
  readonly SRGBColorSpace: string;
  readonly DynamicDrawUsage: number;
}
