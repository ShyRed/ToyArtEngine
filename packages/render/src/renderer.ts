/**
 * The Renderer handle (REN-01, REN-27): backend, canvas, stats and capture. Its types stay
 * three-free; three.js objects behind it are derived state.
 *
 * @module
 */

import type { Entity } from "@toyart/core";

/** Which backend to use: "auto" lets three.js fall back from WebGPU to WebGL2. */
export type RendererPreference = "auto" | "webgpu" | "webgl2";
/** Per-Frame render statistics. */
export interface RenderStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly objects: number;
}
/** Size of a capture. */
export interface CaptureOptions {
  /** Default 1280. */
  readonly width?: number;
  /** Default 720. */
  readonly height?: number;
}
/** Raw pixels of a capture. */
export interface CapturedPixels {
  readonly width: number;
  readonly height: number;
  /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}

/** game.renderer (BrowserGame only). three.js objects behind it are derived state. */
export interface Renderer {
  /** "none" until start() finished creating the backend. */
  readonly backend: "webgpu" | "webgl2" | "none";
  /** The canvas render created inside the container; null until start(). Input attaches pointer events to it. */
  readonly canvas: HTMLCanvasElement | null;
  /** Updated every Frame by render.draw; fps and frameMs are means over the last 0.5 s. */
  readonly stats: Readonly<RenderStats>;
  /**
   * Render the current state once at a fixed size and return a PNG (REN-27). Before start: TAE2002.
   * Defined as `encodePng(await this.capturePixels(options))`, so automation exercises the same path.
   */
  capture(options?: CaptureOptions): Promise<Blob>;
  /** Same render, raw pixels (automation stats, QA-04 later). */
  capturePixels(options?: CaptureOptions): Promise<CapturedPixels>;
  /** Debug only: the derived Object3D (typed unknown so render's public types stay three-free). Never write to it. */
  objectOf(entity: Entity): unknown;
  /**
   * Multiplies screen shake (offset and roll) and the zoom punch. Default 1, or 0 when
   * prefers-reduced-motion is set when the render Plugin is created (createGame). Accessibility
   * setting; a Game may change it at any time.
   */
  shakeScale: number;
}
