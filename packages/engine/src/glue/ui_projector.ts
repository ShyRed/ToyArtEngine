/**
 * The `UiProjector` seam (M05 §7.1, §16.3): adapts the Renderer's allocation-free
 * `projectEntity` / `projectPoint` (the camera state of the last drawn Frame, Floating-Origin
 * aware) for `ui.anchor`, so `@toyart/ui` never imports render. The canvas fills the container and
 * the Overlay root covers it, so canvas CSS px are Overlay px.
 *
 * Internal module: the browser Game handle sets it after the renderer started.
 *
 * @module
 */

import type { Entity, Vec3 } from "@toyart/core";
import type { Renderer } from "@toyart/render";
import type { OverlayPoint, UiProjector } from "@toyart/ui";

/** The projection part of a Renderer (both members are optional on Renderer test doubles). */
export type ProjectingRenderer = Pick<Renderer, "projectEntity" | "projectPoint">;

/**
 * A UiProjector over `renderer`. A renderer without the M05 projection members projects nothing
 * (every anchor stays hidden, as headless).
 */
export function createUiProjector(renderer: ProjectingRenderer): UiProjector {
  return {
    projectEntity(entity: Entity, offset: Readonly<Vec3>, out: OverlayPoint): boolean {
      return renderer.projectEntity?.(entity, offset, out) ?? false;
    },
    projectPoint(position: Readonly<Vec3>, out: OverlayPoint): boolean {
      return renderer.projectPoint?.(position, out) ?? false;
    },
  };
}
