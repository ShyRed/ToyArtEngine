/**
 * Types for the post-processing part of three.js 0.187 (`RenderPipeline`, pass nodes, the TSL
 * functions and addon effect nodes of the post graph, sky and fog nodes, the node frame) that the
 * render backend uses (M03 contract §7.5, §7.6, §8, §11.6), checked against the installed sources.
 * Type-only: importing it never loads three.js.
 *
 * `PostNode` widens the materials file's `TslNode` with the swizzles, math and sampling the post,
 * sky and fog graphs use; every TSL function here returns one.
 *
 * @module
 */

import type { Color, Vector2, Vector3 } from "./three_types_core.ts";
import type { TslNode } from "./three_types_materials.ts";

/** Anything a post TSL operator accepts. */
export type PostInput = TslNode | number;

/** A TSL node with the members the post, sky and fog graphs use. */
export interface PostNode extends TslNode {
  readonly x: PostNode;
  readonly y: PostNode;
  readonly z: PostNode;
  readonly w: PostNode;
  readonly r: PostNode;
  readonly g: PostNode;
  readonly b: PostNode;
  readonly a: PostNode;
  readonly xy: PostNode;
  readonly xz: PostNode;
  readonly yz: PostNode;
  readonly rgb: PostNode;
  readonly xyz: PostNode;
  add(...values: PostInput[]): PostNode;
  sub(...values: PostInput[]): PostNode;
  mul(...values: PostInput[]): PostNode;
  div(...values: PostInput[]): PostNode;
  dot(value: PostInput): PostNode;
  max(value: PostInput): PostNode;
  min(value: PostInput): PostNode;
  pow(value: PostInput): PostNode;
  clamp(min?: PostInput, max?: PostInput): PostNode;
  saturate(): PostNode;
  oneMinus(): PostNode;
  normalize(): PostNode;
  abs(): PostNode;
  length(): PostNode;
  floor(): PostNode;
  negate(): PostNode;
  lessThan(value: PostInput): PostNode;
  greaterThan(value: PostInput): PostNode;
  toVar(name?: string): PostNode;
  /** The value converted to an unsigned integer. */
  toUint(): PostNode;
  /** A copy built in its own cache scope (so a `context` change re-evaluates its inputs). */
  isolate(): PostNode;
  /** The node built with extra builder context (e.g. `getUV` to resample its textures). */
  context(values: Readonly<Record<string, unknown>>): PostNode;
}

/** A uniform node of the post graph; write `value` (never pass style numbers as constants, U2). */
export interface PostUniform<T> extends PostNode {
  value: T;
  setName(name: string): this;
}

/** `PassNode` (three 0.187): the scene pass of the post graph. */
export interface PassNode extends PostNode {
  readonly isPassNode: true;
  readonly renderTarget: { readonly width: number; readonly height: number; samples: number };
  setMRT(mrt: PostNode | null): this;
  getTextureNode(name?: string): PostNode;
  /** Negative view-space Z of the depth texture (perspective). */
  getViewZNode(name?: string): PostNode;
  setResolutionScale(scale: number): this;
  /** Compiles every visible render object in the pass's own render context (target, MRT, samples). */
  compileAsync(renderer: unknown): Promise<void>;
  dispose(): void;
}

/** `MRTNode`: per-attachment blend modes (default: only `output` blends). */
export interface MrtNode extends PostNode {
  setBlendMode(name: string, blend: unknown): this;
}

/** `GTAONode` (addon): its uniforms are written per Frame; `samples` is fixed at creation. */
export interface AoNode extends PostNode {
  resolutionScale: number;
  readonly radius: PostUniform<number>;
  readonly samples: PostUniform<number>;
  useTemporalFiltering: boolean;
  getTextureNode(): PostNode;
  dispose(): void;
}

/** `BloomNode` (addon). */
export interface BloomNode extends PostNode {
  setResolutionScale(scale: number): this;
  getTextureNode(): PostNode;
  dispose(): void;
}

/** `GaussianBlurNode` (addon); sigma is build-time. */
export interface BlurNode extends PostNode {
  resolutionScale: number;
  getTextureNode(): PostNode;
  dispose(): void;
}

/** The addon effect factories (`three/addons/tsl/display/*`), loaded with the backend. */
export interface PostAddons {
  ao(depth: PostNode, normal: PostNode | null, camera: unknown): AoNode;
  bloom(input: PostNode, strength: PostInput, radius: PostInput, threshold: PostInput): BloomNode;
  gaussianBlur(
    input: PostNode,
    direction: PostInput | null,
    sigma: number,
    options?: { readonly resolutionScale?: number },
  ): BlurNode;
  fxaa(input: PostNode): PostNode;
  /** Since M21 (§7): `smaa()` of `SMAANode.js` (three render targets, disposed with the graph). */
  smaa(input: PostNode): SmaaNode;
  /**
   * Since M21 (§8.1): the cascaded shadow node class (`CSMShadowNode.js`). Optional: test doubles
   * and stand-ins without it keep one fitted shadow map.
   */
  readonly csm?: CsmShadowNodeConstructor;
}

/** `SMAANode` (addon): an effect node with its own render targets. */
export interface SmaaNode extends PostNode {
  dispose(): void;
}

/** The `CSMShadowNode` constructor data the cascades use (three 0.187). */
export interface CsmShadowNodeData {
  readonly cascades: number;
  readonly maxFar: number;
  readonly mode: "practical" | "uniform" | "logarithmic" | "custom";
  readonly lightMargin: number;
  readonly customSplitsCallback?: (
    cascades: number,
    near: number,
    far: number,
    breaks: number[],
  ) => void;
}

/** `CSMShadowNode` (addon, three 0.187): the members `backend/shadows/cascades.ts` uses. */
export interface CsmShadowNode {
  fade: boolean;
  /** Null until the node's first build. */
  readonly camera: unknown;
  /** The cascades' placeholder lights, created at the node's first build. */
  readonly lights: readonly {
    readonly shadow: {
      bias: number;
      normalBias: number;
      intensity: number;
      radius: number;
      filterNode?: unknown;
      readonly mapSize: { readonly width: number };
      readonly camera: { readonly left: number; readonly right: number; far: number };
    };
  }[];
  /** Recomputes the cascade splits and bounds (after a camera projection change). */
  updateFrustums(): void;
  dispose(): void;
}

/** `new CSMShadowNode(light, data)`. */
export type CsmShadowNodeConstructor = new (
  light: unknown,
  data: CsmShadowNodeData,
) => CsmShadowNode;

/** The TSL functions and nodes the post, sky and fog graphs use (`three/webgpu`'s `TSL`). */
export interface PostTsl {
  float(value: PostInput): PostNode;
  uint(value: PostInput): PostNode;
  vec2(x: PostInput, y?: PostInput): PostNode;
  vec3(x: PostInput, y?: PostInput, z?: PostInput): PostNode;
  vec4(x: PostInput, y?: PostInput, z?: PostInput, w?: PostInput): PostNode;
  uniform(value: number): PostUniform<number>;
  uniform(value: Color): PostUniform<Color>;
  uniform(value: Vector3): PostUniform<Vector3>;
  mix(a: PostInput, b: PostInput, t: PostInput): PostNode;
  smoothstep(low: PostInput, high: PostInput, x: PostInput): PostNode;
  step(edge: PostInput, x: PostInput): PostNode;
  max(a: PostInput, b: PostInput): PostNode;
  min(a: PostInput, b: PostInput): PostNode;
  abs(value: PostInput): PostNode;
  exp(value: PostInput): PostNode;
  floor(value: PostInput): PostNode;
  length(value: PostInput): PostNode;
  dot(a: PostInput, b: PostInput): PostNode;
  cbrt(value: PostInput): PostNode;
  select(condition: PostInput, whenTrue: PostInput, whenFalse: PostInput): PostNode;
  luminance(color: PostInput): PostNode;
  /** The default texture coordinate (the post quad's UV). */
  uv(): PostNode;
  /** PCG hash of an unsigned seed: a float in [0, 1). */
  hash(seed: PostInput): PostNode;
  pass(scene: unknown, camera: unknown, options?: { readonly samples?: number }): PassNode;
  mrt(outputs: Readonly<Record<string, PostInput>>): MrtNode;
  convertToTexture(node: PostNode): PostNode;
  renderOutput(color: PostInput, toneMapping: number, colorSpace: string): PostNode;
  neutralToneMapping(color: PostInput, exposure: PostInput): PostNode;
  sRGBTransferEOTF(color: PostInput): PostNode;
  sRGBTransferOETF(color: PostInput): PostNode;
  mx_fractal_noise_float(
    position: PostInput,
    octaves: number,
    lacunarity: number,
    diminish: number,
  ): PostNode;
  fog(color: PostInput, factor: PostInput): PostNode;
  /** The lit color of the scene pass (MRT `output`). */
  readonly output: PostNode;
  readonly emissive: PostNode;
  readonly normalView: PostNode;
  readonly positionWorld: PostNode;
  readonly positionView: PostNode;
  readonly positionWorldDirection: PostNode;
  /** 0..1, y = 0 at the top (both backends). */
  readonly screenUV: PostNode;
  /** Fragment coordinate in pixels. */
  readonly screenCoordinate: PostNode;
  /** Drawing-buffer size in pixels. */
  readonly screenSize: PostNode;
}

/** `THREE.RenderPipeline` (the members the post graph uses). */
export interface RenderPipeline {
  /** The graph's output node; replaced only inside a Quality switch (U3). */
  outputNode: TslNode;
  /** false: the graph does its own tone mapping and sRGB encode (§8.1). */
  outputColorTransform: boolean;
  /** Set after replacing `outputNode`. */
  needsUpdate: boolean;
  render(): void;
  dispose(): void;
}

/** `THREE.CanvasTarget`: the drawing-buffer size every pass node resizes to (§11.6). */
export interface CanvasTarget {
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  dispose(): void;
}

/** `renderer._nodes.nodeFrame` (private, pinned to three 0.187): FRAME-updated nodes key on it. */
export interface NodeFrame {
  readonly frameId: number;
  update(): void;
}

/** The `WebGPURenderer` members the post pipeline, capture and the counters use. */
export interface RendererPostMembers {
  /** `debug.onNodeBuilderCreated` fires before every node build (render counters, §8.6). */
  readonly debug: { onNodeBuilderCreated: ((builder: unknown, target: unknown) => void) | null };
  autoClear: boolean;
  /** Private node manager (pinned to three 0.187): the node frame and the render-object nodes. */
  readonly _nodes: {
    readonly nodeFrame: NodeFrame;
    get(renderObject: unknown): { nodeBuilderState?: unknown };
    getForRender(renderObject: unknown, yieldFn?: unknown): unknown;
  };
  getPixelRatio(): number;
  /** Drawing-buffer size of the current canvas target, written into `target`. */
  getDrawingBufferSize(target: Vector2): Vector2;
  /** The canvas target every pass node sizes itself from (capture swaps it, §11.6). */
  getCanvasTarget(): CanvasTarget;
  setCanvasTarget(target: CanvasTarget): void;
  /** Pre-builds pipelines for a direct render (the renderer's current target and MRT only). */
  compileAsync(scene: unknown, camera: unknown): Promise<void>;
}

/** The `three/webgpu` constructors and constants the post pipeline, capture and sky use. */
export interface ThreeModulePostMembers {
  readonly RenderPipeline: new (renderer: unknown, outputNode?: PostNode) => RenderPipeline;
  readonly CanvasTarget: new (
    domElement: { width: number; height: number; readonly style?: unknown },
  ) => CanvasTarget;
  readonly BlendMode: new (blending: number) => unknown;
  readonly Vector3: new (x?: number, y?: number, z?: number) => Vector3;
  readonly MaterialBlending: number;
  readonly NoToneMapping: number;
  readonly LinearSRGBColorSpace: string;
}
