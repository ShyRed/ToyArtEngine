/**
 * Screen projection for world-anchored UI (UI-07, M05 contract §7.1): a snapshot of the camera
 * state the last `render.draw` used (view-projection, near/far, CSS size, Floating Origin), and
 * allocation-free projection of origin-relative points or absolute World Positions into CSS px of
 * the canvas (which the Overlay root covers), depth 0..1 from the near to the far plane.
 *
 * Pure (matrices are column-major arrays like three's `Matrix4.elements`); the backend captures
 * the snapshot after drawing.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { type Matrix4Elements, multiplyMatrices } from "./backend/screen_rect.ts";
import type { ProjectedPoint } from "./renderer.ts";

/**
 * A Vec3 with double fields from the start (its own hidden class), so per-Frame writes of a
 * fractional Floating Origin allocate no HeapNumber.
 */
class OriginScratch implements Vec3 {
  x = 0.5;
  y = 0.5;
  z = 0.5;
}

/** The camera state of one drawn Frame and the projections from it. */
export class ProjectionSnapshot {
  /** World (origin-relative) to clip. */
  readonly viewProjection: Float64Array = new Float64Array(16);
  /**
   * Row 2 of the view matrix (world to camera; elements 2, 6, 10, 14): the camera-space z of an
   * origin-relative point is `row · (x, y, z, 1)`, negative in front of the camera. Since M08, so
   * depths and screen rays work for orthographic views too (M08 §6.1, §8.1).
   */
  readonly viewZRow: Float64Array = new Float64Array(4);
  /** The Floating Origin the Frame was drawn with. */
  readonly origin: Vec3 = new OriginScratch();
  /** The canvas size in CSS px. */
  width = 0;
  height = 0;
  near = 0.1;
  far = 1000;
  /** False until a Frame was captured. */
  valid = false;

  /** Records the camera of the Frame just drawn. Allocation-free. */
  capture(
    projection: Matrix4Elements,
    viewInverse: Matrix4Elements,
    near: number,
    far: number,
    origin: Readonly<Vec3>,
    width: number,
    height: number,
  ): void {
    multiplyMatrices(projection, viewInverse, this.viewProjection);
    const row = this.viewZRow;
    row[0] = viewInverse[2];
    row[1] = viewInverse[6];
    row[2] = viewInverse[10];
    row[3] = viewInverse[14];
    this.near = near;
    this.far = far;
    this.origin.x = origin.x;
    this.origin.y = origin.y;
    this.origin.z = origin.z;
    this.width = width;
    this.height = height;
    this.valid = width > 0 && height > 0;
  }

  /**
   * Projects an origin-relative point into `out` (CSS px from the canvas's top-left, depth 0..1);
   * false when nothing was drawn yet or the point is behind (or on) the camera plane.
   */
  projectRelative(x: number, y: number, z: number, out: ProjectedPoint): boolean {
    if (!this.valid) return false;
    const m = this.viewProjection;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (!(w > 1e-9)) return false;
    const ndcX = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ndcY = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    out.x = (ndcX + 1) * 0.5 * this.width;
    out.y = (1 - ndcY) * 0.5 * this.height;
    // The view-space distance along the view axis (w itself for a perspective camera; an
    // orthographic one has w = 1, so the view matrix row gives it, M08 §8.1).
    const row = this.viewZRow;
    const distance = -(row[0] * x + row[1] * y + row[2] * z + row[3]);
    if (!(distance > 0)) return false;
    const depth = (distance - this.near) / (this.far - this.near);
    out.depth = depth < 0 ? 0 : depth > 1 ? 1 : depth;
    return true;
  }

  /** Projects an absolute World Position (minus the Floating Origin of the drawn Frame) into `out`. */
  projectWorld(position: Readonly<Vec3>, out: ProjectedPoint): boolean {
    return this.projectRelative(
      position.x - this.origin.x,
      position.y - this.origin.y,
      position.z - this.origin.z,
      out,
    );
  }
}
