/**
 * Types for the part of three.js 0.187 (`three/webgpu`, including its `TSL` namespace) that the
 * render backend uses.
 *
 * three.js ships no TypeScript types and the repository pins no `@types/three`, so a dynamic
 * `import("three/webgpu")` is untyped. This file describes exactly the members the backend touches,
 * checked against the installed sources in `node_modules/three/src`. Everything here is type-only:
 * importing it never loads three.js, so the static import graph stays three-free (invariant 8).
 *
 * @module
 */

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
  readonly userData: Record<string, unknown>;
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
}

/** `THREE.PerspectiveCamera`. */
export interface PerspectiveCamera extends Object3D {
  fov: number;
  aspect: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
}

/** `THREE.OrthographicCamera` (shadow cameras). */
export interface OrthographicCamera extends Object3D {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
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
// Materials

/** `THREE.Material` / `NodeMaterial`. */
export interface Material {
  name: string;
  transparent: boolean;
  opacity: number;
  depthTest: boolean;
  depthWrite: boolean;
  toneMapped: boolean;
  needsUpdate: boolean;
  dispose(): void;
}

/** `THREE.MeshStandardNodeMaterial`. */
export interface MeshStandardNodeMaterial extends Material {
  roughness: number;
  metalness: number;
  readonly emissive: Color;
  colorNode: TslNode | null;
  emissiveNode: TslNode | null;
}

/** `THREE.LineBasicNodeMaterial`. */
export interface LineBasicNodeMaterial extends Material {
  vertexColors: boolean;
}

/** `THREE.SpriteNodeMaterial`. */
export interface SpriteMaterial extends Material {
  map: Texture | null;
  sizeAttenuation: boolean;
}

/** `THREE.Texture` / `CanvasTexture`. */
export interface Texture {
  colorSpace: string;
  needsUpdate: boolean;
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
// Renderer

/** `THREE.RenderTarget`. */
export interface RenderTarget {
  readonly width: number;
  readonly height: number;
  dispose(): void;
}

/** `renderer.info`. */
export interface RendererInfo {
  readonly render: { readonly drawCalls: number; readonly triangles: number };
}

/** The constructor parameters of `WebGPURenderer` the backend uses. */
export interface WebGPURendererParameters {
  canvas: HTMLCanvasElement;
  antialias?: boolean;
  forceWebGL?: boolean;
  powerPreference?: "high-performance" | "low-power";
}

/** `THREE.WebGPURenderer`. */
export interface WebGPURenderer {
  readonly backend: {
    readonly isWebGPUBackend?: true;
    readonly isWebGLBackend?: true;
    /** WebGPU backend only: the GPUDevice (its `lost` promise reports device loss). */
    readonly device?: {
      readonly lost?: Promise<{ readonly reason?: string; readonly message?: string }>;
    };
  };
  readonly info: RendererInfo;
  readonly shadowMap: { enabled: boolean; type: number };
  toneMapping: number;
  toneMappingExposure: number;
  outputColorSpace: string;
  init(): Promise<this>;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setClearColor(color: Color, alpha?: number): void;
  render(scene: Object3D, camera: PerspectiveCamera): void;
  setRenderTarget(target: RenderTarget | null): void;
  setOutputRenderTarget(target: RenderTarget | null): void;
  readRenderTargetPixelsAsync(
    target: RenderTarget,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<ArrayBufferView>;
  /**
   * Async in three.js 0.187: it first awaits a pending `init()`, so it rejects when init failed.
   * Call it through `disposeRenderer` (create_renderer.ts), which never leaves a rejection unhandled.
   */
  dispose(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// TSL (three.js shading language)

/** Anything a TSL operator accepts. */
export type TslInput = TslNode | number;

/** A TSL node (the operators and swizzles the toon material uses). */
export interface TslNode {
  readonly isNode: true;
  readonly x: TslNode;
  readonly y: TslNode;
  readonly z: TslNode;
  readonly rgb: TslNode;
  add(...values: TslInput[]): TslNode;
  sub(...values: TslInput[]): TslNode;
  mul(...values: TslInput[]): TslNode;
  div(...values: TslInput[]): TslNode;
  dot(value: TslInput): TslNode;
  max(value: TslInput): TslNode;
  pow(value: TslInput): TslNode;
  clamp(min?: TslInput, max?: TslInput): TslNode;
  saturate(): TslNode;
  oneMinus(): TslNode;
  normalize(): TslNode;
  lessThan(value: TslInput): TslNode;
  toVar(name?: string): TslNode;
  assign(value: TslInput): TslNode;
  addAssign(value: TslInput): TslNode;
  mulAssign(value: TslInput): TslNode;
}

/** A uniform node; set `value` and bump its group to upload. */
export interface TslUniform<T> extends TslNode {
  value: T;
  setGroup(group: TslUniformGroup): this;
  setName(name: string): this;
}

/** A uniform group node (`sharedUniformGroup`). Set `needsUpdate` after changing its uniforms. */
export interface TslUniformGroup {
  needsUpdate: boolean;
}

/** The `TSL` namespace exported by `three/webgpu`. */
export interface Tsl {
  float(value: TslInput): TslNode;
  vec3(x: TslInput, y?: TslInput, z?: TslInput): TslNode;
  uniform(value: number): TslUniform<number>;
  uniform(value: Color): TslUniform<Color>;
  sharedUniformGroup(name: string): TslUniformGroup;
  mix(a: TslInput, b: TslInput, t: TslInput): TslNode;
  smoothstep(low: TslInput, high: TslInput, x: TslInput): TslNode;
  max(a: TslInput, b: TslInput): TslNode;
  pow(a: TslInput, b: TslInput): TslNode;
  dot(a: TslInput, b: TslInput): TslNode;
  cbrt(value: TslInput): TslNode;
  /** Dot product with the working color space luminance coefficients. */
  luminance(color: TslNode): TslNode;
  select(condition: TslNode, whenTrue: TslInput, whenFalse: TslInput): TslNode;
  BRDF_Lambert(inputs: { diffuseColor: TslNode }): TslNode;
  /** View-space shading normal. */
  readonly normalView: TslNode;
  /** Unit vector from the fragment toward the camera, view space. */
  readonly positionViewDirection: TslNode;
  /** Untransformed vertex position. */
  readonly positionGeometry: TslNode;
  /** Base color times (1 - metalness), set by MeshStandardNodeMaterial. */
  readonly diffuseContribution: TslNode;
}

// ---------------------------------------------------------------------------------------------
// Lighting model

/** The `reflectedLight` accumulators of a lighting context. */
export interface ReflectedLight {
  readonly directDiffuse: TslNode;
  readonly directSpecular: TslNode;
  readonly indirectDiffuse: TslNode;
  readonly indirectSpecular: TslNode;
}

/** The node builder, as a lighting model sees it. */
export interface LightingBuilder {
  readonly context: {
    readonly outgoingLight: TslNode;
    readonly irradiance: TslNode;
    readonly ambientOcclusion: TslNode;
    readonly reflectedLight: ReflectedLight;
  };
}

/** The light node handed to `direct()` (AnalyticLightNode). */
export interface AnalyticLightNode {
  readonly light: Light;
  /** The light's color times intensity, before shadowing (set once shadows exist). */
  readonly baseColorNode?: TslNode;
  /** The light's color times intensity (times the shadow, when shadowed). */
  readonly colorNode: TslNode;
  /** The shadow factor (1 = lit), or null without a shadow. */
  readonly shadowNode: TslNode | null;
}

/** What `direct()` receives for one light. */
export interface DirectLightData {
  readonly lightDirection: TslNode;
  readonly lightColor: TslNode;
  readonly reflectedLight: ReflectedLight;
  readonly lightNode: AnalyticLightNode;
}

/** `THREE.LightingModel` instance. */
export interface LightingModel {
  start(builder: LightingBuilder): void;
  finish(builder: LightingBuilder): void;
  direct(data: DirectLightData, builder: LightingBuilder): void;
  indirect(builder: LightingBuilder): void;
}

// ---------------------------------------------------------------------------------------------
// Module

/** The `three/webgpu` module: constructors and constants the backend uses. */
export interface ThreeModule {
  readonly REVISION: string;
  readonly TSL: Tsl;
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
