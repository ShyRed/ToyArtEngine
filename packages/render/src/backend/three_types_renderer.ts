/**
 * Types for the renderer part of three.js 0.187 (`WebGPURenderer`, its info, render targets) that
 * the render backend uses, split from `three_types_core.ts` (which re-exports it) to keep files
 * small. Type-only: importing it never loads three.js (invariant 8).
 *
 * @module
 */

import type {
  Color,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Vector2,
} from "./three_types_core.ts";
import type { RendererPostMembers } from "./three_types_post.ts";

/** `THREE.RenderTarget`. */
export interface RenderTarget {
  readonly width: number;
  readonly height: number;
  dispose(): void;
}

/** `renderer.info`. */
export interface RendererInfo {
  readonly render: { readonly drawCalls: number; readonly triangles: number };
  /** Net live counts; `programs` = live shader stages. */
  readonly memory: { readonly programs: number };
  /** True: three's animation loop resets the render counts each animation frame. */
  autoReset: boolean;
  /** Resets the render counts (draw calls, triangles). */
  reset(): void;
}

/** The constructor parameters of `WebGPURenderer` the backend uses. */
export interface WebGPURendererParameters {
  canvas: HTMLCanvasElement;
  antialias?: boolean;
  forceWebGL?: boolean;
  /** Since M18 (§5.3): timestamp queries where the device has `timestamp-query`. */
  trackTimestamp?: boolean;
  powerPreference?: "high-performance" | "low-power";
}

/** `THREE.WebGPURenderer`. */
export interface WebGPURenderer extends RendererPostMembers {
  readonly backend: {
    readonly isWebGPUBackend?: true;
    readonly isWebGLBackend?: true;
    /** WebGPU backend only: the GPUDevice (its `lost` promise reports device loss). */
    readonly device?: {
      readonly lost?: Promise<{ readonly reason?: string; readonly message?: string }>;
      /** Resolves when the GPU has finished the work submitted so far. */
      readonly queue?: { onSubmittedWorkDone(): Promise<void> };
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
  /** The canvas size in CSS px (what setSize was given), written into `target`. */
  getSize(target: Vector2): Vector2;
  setClearColor(color: Color, alpha?: number): void;
  render(scene: Object3D, camera: PerspectiveCamera | OrthographicCamera): void;
  getPixelRatio(): number;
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
