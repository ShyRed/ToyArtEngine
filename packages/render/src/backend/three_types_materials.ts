/**
 * Types for the part of three.js 0.187 (`three/webgpu`) that the render backend uses: materials, TSL
 * nodes and the lighting model. `three_types.ts` re-exports every split file.
 *
 * three.js ships no TypeScript types and the repository pins no `@types/three`, so a dynamic
 * `import("three/webgpu")` is untyped. These files describe exactly the members the backend
 * touches, checked against the installed sources. Everything here is type-only: importing it never
 * loads three.js, so the static import graph stays three-free (invariant 8).
 *
 * The module members the toy materials, outlines and blob shadows need beyond `ThreeModule` are in
 * `materials/toy_three.ts`.
 *
 * @module
 */

import type { Color, Light } from "./three_types_core.ts";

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
  side: number;
  fog: boolean;
  alphaTest: number;
  vertexColors: boolean;
  polygonOffset: boolean;
  polygonOffsetFactor: number;
  polygonOffsetUnits: number;
  /** Draw triangle edges only (DEV-20 debug wireframe). */
  wireframe: boolean;
  readonly userData: Record<string, unknown>;
  dispose(): void;
}

/** Node slots every `NodeMaterial` has (the ones the backend assigns). */
export interface NodeMaterialSlots {
  colorNode: TslNode | null;
  opacityNode: TslNode | null;
  positionNode: TslNode | null;
  vertexNode: TslNode | null;
  normalNode: TslNode | null;
  emissiveNode: TslNode | null;
  /** A boolean node: false discards the fragment. */
  maskNode: TslNode | null;
}

/** `THREE.MeshStandardNodeMaterial`. */
export interface MeshStandardNodeMaterial extends Material, NodeMaterialSlots {
  roughness: number;
  metalness: number;
  readonly emissive: Color;
  roughnessNode: TslNode | null;
  metalnessNode: TslNode | null;
}

/** `THREE.MeshBasicNodeMaterial`. */
export interface MeshBasicNodeMaterial extends Material, NodeMaterialSlots {
  readonly color: Color;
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
// TSL (three.js shading language)

/** Anything a TSL operator accepts. */
export type TslInput = TslNode | number;

/** A TSL node (the operators and swizzles the toy graphs use). */
export interface TslNode {
  readonly isNode: true;
  readonly x: TslNode;
  readonly y: TslNode;
  readonly z: TslNode;
  readonly w: TslNode;
  readonly xy: TslNode;
  readonly xz: TslNode;
  readonly zw: TslNode;
  readonly xyz: TslNode;
  readonly rgb: TslNode;
  add(...values: TslInput[]): TslNode;
  sub(...values: TslInput[]): TslNode;
  mul(...values: TslInput[]): TslNode;
  div(...values: TslInput[]): TslNode;
  dot(value: TslInput): TslNode;
  max(value: TslInput): TslNode;
  min(value: TslInput): TslNode;
  pow(value: TslInput): TslNode;
  clamp(min?: TslInput, max?: TslInput): TslNode;
  saturate(): TslNode;
  oneMinus(): TslNode;
  negate(): TslNode;
  normalize(): TslNode;
  length(): TslNode;
  abs(): TslNode;
  fract(): TslNode;
  sin(): TslNode;
  cos(): TslNode;
  sqrt(): TslNode;
  lessThan(value: TslInput): TslNode;
  greaterThan(value: TslInput): TslNode;
  greaterThanEqual(value: TslInput): TslNode;
  toVar(name?: string): TslNode;
  assign(value: TslInput): TslNode;
  addAssign(value: TslInput): TslNode;
  mulAssign(value: TslInput): TslNode;
}

/** A uniform node; set `value` (and bump its group, if it has one) to upload. */
export interface TslUniform<T> extends TslNode {
  value: T;
  setGroup(group: TslUniformGroup): this;
  setName(name: string): this;
  /** Sets `value` from `callback` before each object that uses the node is drawn (per draw). */
  onObjectUpdate(callback: (frame: { readonly object?: unknown }) => T): this;
}

/** A uniform group node (`sharedUniformGroup`). Set `needsUpdate` after changing its uniforms. */
export interface TslUniformGroup {
  needsUpdate: boolean;
}

/** The `TSL` namespace exported by `three/webgpu` (the members the backend uses). */
export interface Tsl {
  float(value: TslInput): TslNode;
  int(value: TslInput): TslNode;
  vec2(x: TslInput, y?: TslInput): TslNode;
  vec3(x: TslInput, y?: TslInput, z?: TslInput): TslNode;
  vec4(x: TslInput, y?: TslInput, z?: TslInput, w?: TslInput): TslNode;
  uniform(value: number): TslUniform<number>;
  uniform(value: Color): TslUniform<Color>;
  sharedUniformGroup(name: string): TslUniformGroup;
  attribute(name: string, type?: string): TslNode;
  property(type: string, name: string): TslNode;
  /** Builds a TSL function without inputs; the callback runs once per node build, with the builder. */
  Fn(callback: (builder: NodeBuilderView) => TslNode): () => TslNode;
  If(condition: TslNode, body: () => void): void;
  Discard(): void;
  mix(a: TslInput, b: TslInput, t: TslInput): TslNode;
  smoothstep(low: TslInput, high: TslInput, x: TslInput): TslNode;
  step(edge: TslInput, x: TslInput): TslNode;
  max(a: TslInput, b: TslInput): TslNode;
  min(a: TslInput, b: TslInput): TslNode;
  pow(a: TslInput, b: TslInput): TslNode;
  dot(a: TslInput, b: TslInput): TslNode;
  cross(a: TslInput, b: TslInput): TslNode;
  length(value: TslInput): TslNode;
  normalize(value: TslInput): TslNode;
  abs(value: TslInput): TslNode;
  sin(value: TslInput): TslNode;
  cos(value: TslInput): TslNode;
  exp(value: TslInput): TslNode;
  fract(value: TslInput): TslNode;
  floor(value: TslInput): TslNode;
  sqrt(value: TslInput): TslNode;
  atan(y: TslInput, x?: TslInput): TslNode;
  cbrt(value: TslInput): TslNode;
  fwidth(value: TslInput): TslNode;
  dFdx(value: TslInput): TslNode;
  dFdy(value: TslInput): TslNode;
  hash(seed: TslInput): TslNode;
  /** Dot product with the working color space luminance coefficients. */
  luminance(color: TslNode): TslNode;
  select(condition: TslNode, whenTrue: TslInput, whenFalse: TslInput): TslNode;
  mx_noise_float(position: TslInput): TslNode;
  mx_fractal_noise_float(
    position: TslInput,
    octaves?: TslInput,
    lacunarity?: TslInput,
    diminish?: TslInput,
  ): TslNode;
  mx_cell_noise_float(position: TslInput): TslNode;
  mx_worley_noise_float(position: TslInput): TslNode;
  BRDF_Lambert(inputs: { diffuseColor: TslNode }): TslNode;
  mrt(outputs: Record<string, TslNode>): TslNode;
  /** The first UV set of the geometry. */
  uv(): TslNode;
  /** Samples a texture (decoded to the working color space by its `colorSpace`). */
  texture(value: Texture, uv?: TslInput): TslNode;
  /** View-space shading normal. */
  readonly normalView: TslNode;
  /** Object-space normal (before the normal node). */
  readonly normalLocal: TslNode;
  /** World-space normal. */
  readonly normalWorld: TslNode;
  /** Unit vector from the fragment toward the camera, view space. */
  readonly positionViewDirection: TslNode;
  /** Untransformed vertex position. */
  readonly positionGeometry: TslNode;
  /** Object-space position (after the position node). */
  readonly positionLocal: TslNode;
  /** The material's output color (vec4) as the scene pass's MRT outputs read it. */
  readonly output: TslNode;
  /** World-space position. */
  readonly positionWorld: TslNode;
  /** View-space position. */
  readonly positionView: TslNode;
  /** Base color times (1 - metalness), set by MeshStandardNodeMaterial. */
  readonly diffuseContribution: TslNode;
  /** The material's base color property (rgb, opacity in a). */
  readonly diffuseColor: TslNode;
  /** World-space geometry normal (no normal node). */
  readonly normalWorldGeometry: TslNode;
  /** The `EmissiveColor` property the material's emissive node is assigned to. */
  readonly emissive: TslNode;
  /** World scale of the object (from its world matrix). */
  readonly modelScale: TslNode;
  readonly modelViewMatrix: TslNode;
  /** World normal matrix of the object. */
  readonly modelNormalMatrix: TslNode;
  readonly cameraViewMatrix: TslNode;
  readonly cameraProjectionMatrix: TslNode;
  /** Size of the current render target or drawing buffer, in physical pixels. */
  readonly screenSize: TslNode;
  /** The fragment's position in physical pixels of the render target or drawing buffer. */
  readonly screenCoordinate: TslNode;
  /** Index of the instance being drawn. */
  readonly instanceIndex: TslNode;
  readonly PI: TslNode;
}

/** What a TSL `Fn` callback sees of the node builder. */
export interface NodeBuilderView {
  readonly material: (Material & { readonly isToyMaterial?: true }) | null;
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
