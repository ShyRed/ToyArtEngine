/**
 * A test-only {@link UiProjector} (M05 contract §7.1): projects with a fixed scale around a screen
 * center, so tests know exactly where a World Position lands, and reports "behind the camera" for
 * positions with `z > behindZ`. Entities project through their `transform.position`. Counts calls.
 *
 * Tests only (not exported from mod.ts); import it by relative path.
 *
 * @module
 */

import type { Entity, Vec3 } from "@toyart/core";
import type { OverlayPoint, UiProjector } from "../anchors/anchors.ts";

/** A projector with screen x = centerX + x · scale, screen y = centerY − y · scale. */
export class FakeProjector implements UiProjector {
  centerX = 400;
  centerY = 300;
  /** CSS px per meter. */
  scale = 10;
  /** Positions with z above this are behind the camera. */
  behindZ = 50;
  /** Entities without a render object (projectEntity returns false). */
  readonly unrendered = new Set<number>();
  calls = 0;

  projectEntity(entity: Entity, offset: Readonly<Vec3>, out: OverlayPoint): boolean {
    this.calls++;
    const position = entity.transform?.position;
    if (position === undefined || this.unrendered.has(entity.id)) return false;
    return this.#project(position.x + offset.x, position.y + offset.y, position.z + offset.z, out);
  }

  projectPoint(position: Readonly<Vec3>, out: OverlayPoint): boolean {
    this.calls++;
    return this.#project(position.x, position.y, position.z, out);
  }

  #project(x: number, y: number, z: number, out: OverlayPoint): boolean {
    if (z > this.behindZ) return false;
    out.x = this.centerX + x * this.scale;
    out.y = this.centerY - y * this.scale;
    out.depth = 0.5;
    return true;
  }
}
