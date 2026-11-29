/**
 * World-anchored UI (UI-07, M05 contract §7): `ui.anchor(element, options)` moves an element in the
 * Overlay's `world` layer to the projection of an Entity's rendered transform or a World Position,
 * through the {@link UiProjector} seam engine glue implements over the Renderer (ui never imports
 * render).
 *
 * Per Frame: the evaluate pass projects every anchor (and asks the optional occlusion test); the
 * read pass measures elements whose size is not cached yet (once after attach, again in the flush
 * after a locale change wrote the new text, or after `remeasure`) and the clamp box (only when the
 * Overlay root's size changed: `getBoundingClientRect` allocates); the write pass aligns, clamps,
 * rounds to 0.25 px and writes the position only when it or the visibility changed. Anchored
 * elements are localized like mounted ones (`data-toy-text`, ...). A despawned Entity disposes its anchor.
 * Headless (no projector) anchors stay hidden and the logic still runs. Allocation-free in steady
 * state (I14). The record logic lives in `anchor_record.ts`.
 *
 * @module
 */

import type { Entity, Vec3, World } from "@toyart/core";
import type { Selector } from "../bindings/bound.ts";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { AnchorRecord, AxisStrings, type ClampBox } from "./anchor_record.ts";

/** Output of a projection: CSS px relative to the Overlay root, depth 0..1 (near..far). */
export interface OverlayPoint {
  x: number;
  y: number;
  depth: number;
}

/** Implemented by engine glue over the Renderer; absent in headless Games. */
export interface UiProjector {
  /**
   * Projects the Entity's rendered transform (alpha-interpolated, Floating-Origin-relative, the
   * Used Camera of the last drawn Frame) plus `offset` (meters, world axes) into `out`.
   * Returns false when the Entity has no render object or the point is behind the camera.
   */
  projectEntity(entity: Entity, offset: Readonly<Vec3>, out: OverlayPoint): boolean;
  /** Projects an absolute World Position (Floating-Origin aware) into `out`; false behind the camera. */
  projectPoint(position: Readonly<Vec3>, out: OverlayPoint): boolean;
}

/** Options of ui.anchor. */
export interface AnchorOptions {
  /** Follow this Entity's rendered transform. Exactly one of `entity` / `position` (TAE9405 otherwise). */
  readonly entity?: Entity;
  /** Or follow a World Position: a fixed point or a selector re-read every flush (a hit point for a damage number). */
  readonly position?: Readonly<Vec3> | Selector<Readonly<Vec3>>;
  /** Meters added to the Entity's origin or the position. Default { x: 0, y: 1.2, z: 0 } with `entity` (TUNED: above a toy's head), zero with `position`. */
  readonly offset?: Readonly<Vec3>;
  /** Keep the element inside the Overlay minus safe areas and this margin (px). Default false. */
  readonly clamp?: boolean | { readonly marginPx: number };
  /** Hide when the point is behind the camera. Default true. */
  readonly hideBehindCamera?: boolean;
  /** Optional occlusion test (e.g. a physics ray from the camera); true hides. Called once per Frame with the projected World Position (and the Entity when anchored to one). */
  readonly occluded?: (position: Readonly<Vec3>, world: World, entity: Entity | null) => boolean;
  /** Pixel offset applied after projection (e.g. center the element). Default: element centered horizontally, bottom at the point. */
  readonly align?: "bottom-center" | "center";
}

/** A live anchor. */
export interface Anchor {
  /** Shown this Frame (projected, not behind the camera or occluded, and measured). */
  readonly visible: boolean;
  /** Placed left edge in Overlay px (aligned, clamped, rounded to 0.25 px). */
  readonly x: number;
  /** Placed top edge in Overlay px (aligned, clamped, rounded to 0.25 px). */
  readonly y: number;
  /** Removes the element and stops following (also happens when the anchored Entity despawns). */
  dispose(): void;
}

/** The anchors part: `ui.anchor`, the projector seam and the flush hooks. */
export interface UiAnchors extends UiFramePart {
  /** Moves `element` (mounted into the world layer by this call) to follow the Entity or the position. */
  anchor(element: UiElement, options: AnchorOptions): Anchor;
  /** Sets the projector (engine glue after renderer start; null headless). */
  setProjector(projector: UiProjector | null): void;
}

/** Validates the options of ui.anchor (TAE9405 lists every problem). */
function validateAnchorOptions(options: AnchorOptions): void {
  const problems: { path: string; message: string }[] = [];
  if ((options.entity === undefined) === (options.position === undefined)) {
    problems.push({ path: "entity", message: "give exactly one of entity and position" });
  }
  const clamp = options.clamp;
  if (typeof clamp === "object" && !(clamp.marginPx >= 0)) {
    problems.push({ path: "clamp.marginPx", message: "must be a number >= 0" });
  }
  if (problems.length > 0) throw uiErrors.invalidUiArguments({ site: "ui.anchor" }, problems);
}

/** Creates the anchors part of one runtime. */
export function createAnchors(deps: UiPartDeps): UiAnchors {
  const records: AnchorRecord[] = [];
  const strings = new AxisStrings();
  const clampBox: ClampBox = { left: 0, top: 0, right: 0, bottom: 0, valid: false };
  /** The Overlay root size the clamp box was read at [width, height] (typed: no boxing). */
  const clampBoxSize = new Float64Array([Number.NaN, Number.NaN]);
  let projector: UiProjector | null = null;
  let localeVersion = -1;
  let clamping = 0;

  const remove = (record: AnchorRecord) => {
    const index = records.indexOf(record);
    if (index >= 0) records.splice(index, 1);
    if (record.clamps) clamping--;
    record.stopLocalize?.();
    record.stopLocalize = null;
  };

  return {
    anchor(element, options) {
      validateAnchorOptions(options);
      const record = new AnchorRecord(element, options, deps.world, remove);
      element.toggleAttribute("hidden", true);
      deps.overlay.layer("world")?.append(element);
      record.stopLocalize = deps.ui.localize(element);
      records.push(record);
      if (record.clamps) clamping++;
      return record;
    },
    setProjector(next) {
      projector = next;
    },
    evaluate() {
      for (let i = records.length - 1; i >= 0; i--) records[i].evaluate(projector);
    },
    read() {
      if (records.length === 0) return;
      if (clamping > 0) readClampBox(deps, clampBox, clampBoxSize);
      for (let i = 0; i < records.length; i++) records[i].read();
    },
    write() {
      // The localization part wrote the new locale's text earlier in this write pass: measure
      // in the next read pass, so the cached size is the new text's.
      const version = deps.ui.localization.version;
      if (version !== localeVersion) {
        localeVersion = version;
        for (let i = 0; i < records.length; i++) records[i].remeasure();
      }
      const layer = deps.overlay.layer("world");
      for (let i = records.length - 1; i >= 0; i--) records[i].write(layer, clampBox, strings);
    },
    dispose() {
      for (let i = records.length - 1; i >= 0; i--) records[i].dispose();
      records.length = 0;
    },
  };
}

/**
 * The clamp box in Overlay coordinates: the Overlay minus the safe-area padding of the `hud` grid,
 * read from the top-left and bottom-right slots (their padding is `max(gutter, safe area)`). Read
 * again only when the root's size changed (the gutter and the safe areas change with it), since
 * every `getBoundingClientRect` allocates a rect in browsers (I14).
 */
function readClampBox(deps: UiPartDeps, box: ClampBox, size: Float64Array): void {
  const root = deps.overlay.root;
  const topLeft = deps.overlay.slot("top-left");
  const bottomRight = deps.overlay.slot("bottom-right");
  if (root === null || topLeft === null || bottomRight === null) {
    box.valid = false;
    size[0] = Number.NaN;
    return;
  }
  const width = root.clientWidth ?? Number.NaN;
  const height = root.clientHeight ?? Number.NaN;
  if (width === size[0] && height === size[1]) return;
  size[0] = width;
  size[1] = height;
  const origin = root.getBoundingClientRect();
  const first = topLeft.getBoundingClientRect();
  const last = bottomRight.getBoundingClientRect();
  box.left = first.left - origin.left;
  box.top = first.top - origin.top;
  box.right = last.left + last.width - origin.left;
  box.bottom = last.top + last.height - origin.top;
  box.valid = box.right > box.left && box.bottom > box.top;
}
