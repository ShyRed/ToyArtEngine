/**
 * Debug draw (REN-26 seam): immediate-mode debug shapes recorded by core, drawn by render.
 *
 * Core records commands into preallocated buffers: one buffer per lifetime ("tick" and "frame"),
 * each holding 8192 line segments and 256 text labels. Every shape becomes segments (a box 12, an
 * arrow 5, a sphere 3 circles of {@link SPHERE_CIRCLE_SEGMENTS}). A shape that does not fit is
 * dropped whole, and TAE1304 is logged once per Frame. Recording never allocates.
 *
 * @module
 */

import type { ColorRef, Vec3 } from "../ecs/schema.ts";
import { coreErrors } from "../errors/core_errors.ts";
import { getLogger } from "../log/logger.ts";

/**
 * Immediate-mode debug shapes in World Positions. Calls made in Tick phases last until the next Tick
 * starts; calls made in frame phases last one Frame. No-op (returns at once) when `enabled` is false,
 * which is the case headless and in production builds.
 */
export interface DebugDraw {
  readonly enabled: boolean;
  line(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void;
  arrow(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void;
  box(center: Readonly<Vec3>, size: Readonly<Vec3>, color?: ColorRef): void;
  sphere(center: Readonly<Vec3>, radius: number, color?: ColorRef): void;
  text(position: Readonly<Vec3>, text: string, color?: ColorRef): void;
  /**
   * The recorded shapes, for render's `debug_draw_three.ts` (read-only; core clears them). `tick`
   * holds what Tick phases drew since the latest Tick started, `frame` what this Frame drew.
   */
  readonly buffers: { readonly tick: DebugDrawBuffer; readonly frame: DebugDrawBuffer };
}

/**
 * One lifetime's recorded shapes as flat, preallocated arrays. Entries past the counts are stale.
 * A color is the `ColorRef` the caller passed, or undefined for render's default debug color.
 */
export interface DebugDrawBuffer {
  /** Line segments recorded (at most {@link DEBUG_DRAW_SEGMENT_CAPACITY}). */
  readonly segmentCount: number;
  /** 6 numbers per segment: from x, y, z, to x, y, z (float64 World Positions). */
  readonly segmentPositions: Float64Array;
  /** One color per segment. */
  readonly segmentColors: readonly (ColorRef | undefined)[];
  /** Labels recorded (at most {@link DEBUG_DRAW_LABEL_CAPACITY}). */
  readonly labelCount: number;
  /** 3 numbers per label: x, y, z. */
  readonly labelPositions: Float64Array;
  readonly labelTexts: readonly string[];
  readonly labelColors: readonly (ColorRef | undefined)[];
}

/** Line segments each lifetime buffer holds. */
export const DEBUG_DRAW_SEGMENT_CAPACITY = 8192;
/** Text labels each lifetime buffer holds. */
export const DEBUG_DRAW_LABEL_CAPACITY = 256;
/** Segments per circle of a sphere (a sphere draws three circles). */
export const SPHERE_CIRCLE_SEGMENTS = 16;
/** Segments of an arrow: the shaft plus four head lines. */
const ARROW_SEGMENTS = 5;
/** Segments of a box. */
const BOX_SEGMENTS = 12;
/** Arrow head length as a fraction of the arrow length. */
const ARROW_HEAD_FRACTION = 0.2;

/** Which buffer a call records into. */
export type DebugDrawLifetime = "tick" | "frame";

/** Internal: the Resource value plus the controls the Simulation uses. */
export interface DebugDrawInternal extends DebugDraw {
  /** The buffer new calls record into; the Simulation sets it per phase. */
  lifetime: DebugDrawLifetime;
  /** Empty one buffer (tick: when a Tick starts; frame: when a Frame ends). */
  clear(lifetime: DebugDrawLifetime): void;
  /** Allow the next overflow warning (called once per Frame). */
  endFrame(): void;
}

const log = getLogger("core");

class Buffer implements DebugDrawBuffer {
  segmentCount = 0;
  readonly segmentPositions = new Float64Array(DEBUG_DRAW_SEGMENT_CAPACITY * 6);
  readonly segmentColors: (ColorRef | undefined)[] = new Array(DEBUG_DRAW_SEGMENT_CAPACITY).fill(
    undefined,
  );
  labelCount = 0;
  readonly labelPositions = new Float64Array(DEBUG_DRAW_LABEL_CAPACITY * 3);
  readonly labelTexts: string[] = new Array(DEBUG_DRAW_LABEL_CAPACITY).fill("");
  readonly labelColors: (ColorRef | undefined)[] = new Array(DEBUG_DRAW_LABEL_CAPACITY).fill(
    undefined,
  );

  clear(): void {
    this.segmentCount = 0;
    this.labelCount = 0;
  }

  segment(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    color: ColorRef | undefined,
  ): void {
    const offset = this.segmentCount * 6;
    const positions = this.segmentPositions;
    positions[offset] = ax;
    positions[offset + 1] = ay;
    positions[offset + 2] = az;
    positions[offset + 3] = bx;
    positions[offset + 4] = by;
    positions[offset + 5] = bz;
    this.segmentColors[this.segmentCount] = color;
    this.segmentCount++;
  }
}

/** Internal: create a World's debug draw. Disabled instances record nothing. */
export function createDebugDraw(options: { readonly enabled: boolean }): DebugDrawInternal {
  return new Recorder(options.enabled);
}

class Recorder implements DebugDrawInternal {
  readonly enabled: boolean;
  lifetime: DebugDrawLifetime = "frame";
  readonly #tick = new Buffer();
  readonly #frame = new Buffer();
  readonly buffers: { readonly tick: DebugDrawBuffer; readonly frame: DebugDrawBuffer };
  #warnedThisFrame = false;

  constructor(enabled: boolean) {
    this.enabled = enabled;
    this.buffers = { tick: this.#tick, frame: this.#frame };
  }

  clear(lifetime: DebugDrawLifetime): void {
    (lifetime === "tick" ? this.#tick : this.#frame).clear();
  }

  endFrame(): void {
    this.#warnedThisFrame = false;
  }

  line(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void {
    if (!this.enabled) return;
    const buffer = this.#reserve(1, "segments");
    if (buffer === undefined) return;
    buffer.segment(from.x, from.y, from.z, to.x, to.y, to.z, color);
  }

  arrow(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void {
    if (!this.enabled) return;
    const buffer = this.#reserve(ARROW_SEGMENTS, "segments");
    if (buffer === undefined) return;
    buffer.segment(from.x, from.y, from.z, to.x, to.y, to.z, color);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length === 0) {
      // A zero-length arrow has no direction: draw its head as a degenerate point.
      for (let i = 1; i < ARROW_SEGMENTS; i++) {
        buffer.segment(to.x, to.y, to.z, to.x, to.y, to.z, color);
      }
      return;
    }
    const ux = dx / length;
    const uy = dy / length;
    const uz = dz / length;
    // Two unit vectors perpendicular to the arrow: p = normalize(u x h), q = u x p, where the
    // helper h is +Y, or +X when the arrow is nearly vertical (h has no z component).
    const helperIsY = Math.abs(uy) < 0.9;
    const hx = helperIsY ? 0 : 1;
    const hy = helperIsY ? 1 : 0;
    let px = -uz * hy;
    let py = uz * hx;
    let pz = ux * hy - uy * hx;
    const pLength = Math.sqrt(px * px + py * py + pz * pz);
    px /= pLength;
    py /= pLength;
    pz /= pLength;
    const qx = uy * pz - uz * py;
    const qy = uz * px - ux * pz;
    const qz = ux * py - uy * px;
    const head = length * ARROW_HEAD_FRACTION;
    const baseX = to.x - ux * head;
    const baseY = to.y - uy * head;
    const baseZ = to.z - uz * head;
    const spread = head * 0.5;
    buffer.segment(
      to.x,
      to.y,
      to.z,
      baseX + px * spread,
      baseY + py * spread,
      baseZ + pz * spread,
      color,
    );
    buffer.segment(
      to.x,
      to.y,
      to.z,
      baseX - px * spread,
      baseY - py * spread,
      baseZ - pz * spread,
      color,
    );
    buffer.segment(
      to.x,
      to.y,
      to.z,
      baseX + qx * spread,
      baseY + qy * spread,
      baseZ + qz * spread,
      color,
    );
    buffer.segment(
      to.x,
      to.y,
      to.z,
      baseX - qx * spread,
      baseY - qy * spread,
      baseZ - qz * spread,
      color,
    );
  }

  box(center: Readonly<Vec3>, size: Readonly<Vec3>, color?: ColorRef): void {
    if (!this.enabled) return;
    const buffer = this.#reserve(BOX_SEGMENTS, "segments");
    if (buffer === undefined) return;
    const x0 = center.x - size.x / 2;
    const x1 = center.x + size.x / 2;
    const y0 = center.y - size.y / 2;
    const y1 = center.y + size.y / 2;
    const z0 = center.z - size.z / 2;
    const z1 = center.z + size.z / 2;
    // Bottom and top rectangles, then the four vertical edges.
    buffer.segment(x0, y0, z0, x1, y0, z0, color);
    buffer.segment(x1, y0, z0, x1, y0, z1, color);
    buffer.segment(x1, y0, z1, x0, y0, z1, color);
    buffer.segment(x0, y0, z1, x0, y0, z0, color);
    buffer.segment(x0, y1, z0, x1, y1, z0, color);
    buffer.segment(x1, y1, z0, x1, y1, z1, color);
    buffer.segment(x1, y1, z1, x0, y1, z1, color);
    buffer.segment(x0, y1, z1, x0, y1, z0, color);
    buffer.segment(x0, y0, z0, x0, y1, z0, color);
    buffer.segment(x1, y0, z0, x1, y1, z0, color);
    buffer.segment(x1, y0, z1, x1, y1, z1, color);
    buffer.segment(x0, y0, z1, x0, y1, z1, color);
  }

  sphere(center: Readonly<Vec3>, radius: number, color?: ColorRef): void {
    if (!this.enabled) return;
    const buffer = this.#reserve(SPHERE_CIRCLE_SEGMENTS * 3, "segments");
    if (buffer === undefined) return;
    const step = (Math.PI * 2) / SPHERE_CIRCLE_SEGMENTS;
    const { x, y, z } = center;
    for (let i = 0; i < SPHERE_CIRCLE_SEGMENTS; i++) {
      const c0 = Math.cos(i * step) * radius;
      const s0 = Math.sin(i * step) * radius;
      const c1 = Math.cos((i + 1) * step) * radius;
      const s1 = Math.sin((i + 1) * step) * radius;
      buffer.segment(x + c0, y + s0, z, x + c1, y + s1, z, color); // XY plane
      buffer.segment(x + c0, y, z + s0, x + c1, y, z + s1, color); // XZ plane (ground)
      buffer.segment(x, y + c0, z + s0, x, y + c1, z + s1, color); // YZ plane
    }
  }

  text(position: Readonly<Vec3>, text: string, color?: ColorRef): void {
    if (!this.enabled) return;
    const buffer = this.#reserve(1, "labels");
    if (buffer === undefined) return;
    const index = buffer.labelCount;
    buffer.labelPositions[index * 3] = position.x;
    buffer.labelPositions[index * 3 + 1] = position.y;
    buffer.labelPositions[index * 3 + 2] = position.z;
    buffer.labelTexts[index] = text;
    buffer.labelColors[index] = color;
    buffer.labelCount++;
  }

  /** The current buffer if `count` more segments or labels fit; otherwise warns (once per Frame). */
  #reserve(count: number, kind: "segments" | "labels"): Buffer | undefined {
    const buffer = this.lifetime === "tick" ? this.#tick : this.#frame;
    const used = kind === "segments" ? buffer.segmentCount : buffer.labelCount;
    const capacity = kind === "segments" ? DEBUG_DRAW_SEGMENT_CAPACITY : DEBUG_DRAW_LABEL_CAPACITY;
    if (used + count <= capacity) return buffer;
    if (!this.#warnedThisFrame) {
      this.#warnedThisFrame = true;
      log.warn(coreErrors.debugDrawOverflow({ kind, lifetime: this.lifetime, capacity }));
    }
    return undefined;
  }
}
