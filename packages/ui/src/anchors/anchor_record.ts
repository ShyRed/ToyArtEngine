/**
 * One live anchor of `ui.anchor` (M05 contract §7.2): its projection in the evaluate pass, its size
 * measurement in the read pass and its position and visibility writes in the write pass.
 *
 * The position is written as the element's `--toy-anchor-x` / `--toy-anchor-y` custom properties,
 * which `BASE_CSS` turns into `transform: translate3d(x, y, 0)` for every child of the `world`
 * layer; each axis string comes from a per-runtime cache by the 0.25 px quantized value, so a
 * moving anchor allocates nothing once its positions were seen (implementation note in §7.2).
 * A not yet measured element is shown with `visibility: hidden` for one Frame so the read pass can
 * measure it before it appears.
 *
 * @module
 */

import type { Entity, Vec3, World } from "@toyart/core";
import type { Selector } from "../bindings/bound.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import type { Anchor, AnchorOptions, OverlayPoint, UiProjector } from "./anchors.ts";

/** Default offset above an anchored Entity's origin (meters, TUNED: above a toy's head). */
export const DEFAULT_ENTITY_OFFSET: Readonly<Vec3> = { x: 0, y: 1.2, z: 0 };
/** Positions are rounded to this fraction of a CSS px (0.25 px). */
const QUANTUM = 4;
/** Cached axis strings per runtime before the cache starts over. */
const AXIS_CACHE_SIZE = 16_384;

/** The clamp box in Overlay px (refreshed in the read pass while an anchor clamps). */
export interface ClampBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  valid: boolean;
}

/** `"<v>px"` strings by quantized value (one per runtime; allocation-free on hits). */
export class AxisStrings {
  readonly #byValue = new Map<number, string>();

  /** The string of `quantized / 4` px. */
  get(quantized: number): string {
    const cached = this.#byValue.get(quantized);
    if (cached !== undefined) return cached;
    if (this.#byValue.size >= AXIS_CACHE_SIZE) this.#byValue.clear();
    const text = `${quantized / QUANTUM}px`;
    this.#byValue.set(quantized, text);
    return text;
  }
}

/**
 * A projected point whose fields start as non-integer doubles, so V8 keeps them in double
 * representation and per-Frame writes of moving positions allocate no HeapNumber (I14).
 */
class PointScratch implements OverlayPoint {
  x = 0.5;
  y = 0.5;
  depth = 0.5;
}

/** A Vec3 scratch with double fields from the start (see {@link PointScratch}). */
class Vec3Scratch implements Vec3 {
  x = 0.5;
  y = 0.5;
  z = 0.5;
}

/** One anchor (the {@link Anchor} handle Game code holds). */
export class AnchorRecord implements Anchor {
  visible = false;
  /** The cached size is valid (false after attach and after a locale change). */
  measured = false;
  readonly clamps: boolean;
  /** Stops localizing the element (set by the anchors part, called on removal). */
  stopLocalize: (() => void) | null = null;
  readonly #element: UiElement;
  readonly #world: World;
  readonly #entity: Entity | null;
  readonly #fixed: Readonly<Vec3> | null;
  readonly #selector: Selector<Readonly<Vec3>> | null;
  readonly #offset = new Vec3Scratch();
  readonly #margin: number;
  readonly #hideBehindCamera: boolean;
  readonly #occluded: AnchorOptions["occluded"];
  readonly #centered: boolean;
  readonly #onRemove: (record: AnchorRecord) => void;
  /** The last successful projection (kept while hidden behind the camera). */
  readonly #point = new PointScratch();
  readonly #candidate = new PointScratch();
  readonly #scratch = new Vec3Scratch();
  /** The placed position (x, y) in Overlay px, in a typed array: no boxing per Frame. */
  readonly #placed = new Float64Array(2);
  #width = 0;
  #height = 0;
  #hasPoint = false;
  #wantVisible = false;
  #revealedForMeasure = false;
  /** Measure again in the next read pass although a size is cached (the element stays shown). */
  #remeasure = false;
  #writtenVisible = false;
  #writtenX = Number.NaN;
  #writtenY = Number.NaN;
  #despawned = false;
  #disposed = false;

  constructor(
    element: UiElement,
    options: AnchorOptions,
    world: World,
    onRemove: (record: AnchorRecord) => void,
  ) {
    this.#element = element;
    this.#world = world;
    this.#entity = options.entity ?? null;
    const position = options.position;
    this.#selector = typeof position === "function" ? position : null;
    this.#fixed = position !== undefined && typeof position !== "function" ? position : null;
    const offset = options.offset ?? (this.#entity !== null ? DEFAULT_ENTITY_OFFSET : null);
    this.#offset.x = offset?.x ?? 0;
    this.#offset.y = offset?.y ?? 0;
    this.#offset.z = offset?.z ?? 0;
    const clamp = options.clamp ?? false;
    this.#margin = clamp === false ? -1 : clamp === true ? 0 : clamp.marginPx;
    this.clamps = this.#margin >= 0;
    this.#hideBehindCamera = options.hideBehindCamera ?? true;
    this.#occluded = options.occluded;
    this.#centered = options.align === "center";
    this.#onRemove = onRemove;
  }

  /** The placed x in Overlay px (rounded to 0.25 px). */
  get x(): number {
    return this.#placed[0];
  }

  /** The placed y in Overlay px (rounded to 0.25 px). */
  get y(): number {
    return this.#placed[1];
  }

  /** Evaluate pass: projection, despawn check and occlusion (no DOM access). */
  evaluate(projector: UiProjector | null): void {
    if (this.#disposed) return;
    const entity = this.#entity;
    if (entity !== null && !this.#world.isAlive(entity)) {
      this.#despawned = true;
      this.#wantVisible = false;
      return;
    }
    if (projector === null) {
      this.#wantVisible = false;
      return;
    }
    let projected: boolean;
    if (entity !== null) {
      projected = projector.projectEntity(entity, this.#offset, this.#candidate);
    } else {
      const position = this.#position();
      if (position === null) {
        this.#wantVisible = false;
        return;
      }
      projected = projector.projectPoint(position, this.#candidate);
    }
    if (projected) {
      this.#hasPoint = true;
      this.#point.x = this.#candidate.x;
      this.#point.y = this.#candidate.y;
      this.#point.depth = this.#candidate.depth;
    }
    let show = projected || (!this.#hideBehindCamera && this.#hasPoint);
    const occluded = this.#occluded;
    if (show && occluded !== undefined) {
      const position = entity !== null ? this.#entityPosition(entity) : this.#scratch;
      if (position !== null && occluded(position, this.#world, entity)) show = false;
    }
    this.#wantVisible = show;
  }

  /**
   * The element's content changed size (new locale text, a Game's own text change): a shown
   * element is measured again in the next read pass and keeps its old size until then; a hidden
   * one is measured when it is next revealed.
   */
  remeasure(): void {
    if (this.#writtenVisible) this.#remeasure = true;
    else this.measured = false;
  }

  /** Read pass: measures the element once it can be laid out (shown or revealed for measuring). */
  read(): void {
    if (this.#disposed || this.#element.parentElement === null) return;
    if (this.measured && !this.#remeasure) return;
    if (!this.#revealedForMeasure && !this.#writtenVisible) return;
    const rect = this.#element.getBoundingClientRect();
    this.#width = rect.width;
    this.#height = rect.height;
    this.measured = true;
    this.#remeasure = false;
  }

  /** Write pass: removal, mounting, measuring reveal, position and visibility (only on change). */
  write(layer: UiElement | null, box: Readonly<ClampBox>, strings: AxisStrings): void {
    if (this.#disposed) return;
    const element = this.#element;
    if (this.#despawned) {
      this.dispose();
      return;
    }
    if (element.parentElement === null && layer !== null) layer.append(element);
    if (this.#wantVisible && !this.measured) {
      if (!this.#revealedForMeasure) {
        this.#revealedForMeasure = true;
        element.style.setProperty("visibility", "hidden");
        element.toggleAttribute("hidden", false);
      }
      this.visible = false;
      return;
    }
    if (this.#revealedForMeasure) {
      this.#revealedForMeasure = false;
      element.style.removeProperty("visibility");
      if (!this.#wantVisible) element.toggleAttribute("hidden", true);
    }
    if (!this.#wantVisible) {
      if (this.#writtenVisible) element.toggleAttribute("hidden", true);
      this.#writtenVisible = false;
      this.visible = false;
      return;
    }
    this.#place(box);
    const qx = Math.round(this.#placed[0] * QUANTUM);
    const qy = Math.round(this.#placed[1] * QUANTUM);
    this.#placed[0] = qx / QUANTUM;
    this.#placed[1] = qy / QUANTUM;
    if (qx !== this.#writtenX) {
      this.#writtenX = qx;
      element.style.setProperty("--toy-anchor-x", strings.get(qx));
    }
    if (qy !== this.#writtenY) {
      this.#writtenY = qy;
      element.style.setProperty("--toy-anchor-y", strings.get(qy));
    }
    if (!this.#writtenVisible) element.toggleAttribute("hidden", false);
    this.#writtenVisible = true;
    this.visible = true;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.visible = false;
    this.#element.remove();
    this.#onRemove(this);
  }

  /** Aligns the projected point by the measured size and clamps into the box. */
  #place(box: Readonly<ClampBox>): void {
    let x = this.#point.x - this.#width / 2;
    let y = this.#point.y - (this.#centered ? this.#height / 2 : this.#height);
    const margin = this.#margin;
    if (margin >= 0 && box.valid) {
      x = Math.min(
        Math.max(x, box.left + margin),
        Math.max(box.left + margin, box.right - this.#width - margin),
      );
      y = Math.min(
        Math.max(y, box.top + margin),
        Math.max(box.top + margin, box.bottom - this.#height - margin),
      );
    }
    this.#placed[0] = x;
    this.#placed[1] = y;
  }

  /** The World Position this Frame (fixed or selected) plus the offset, in the scratch vector. */
  #position(): Readonly<Vec3> | null {
    let base = this.#fixed;
    if (this.#selector !== null) {
      try {
        base = this.#selector(this.#world);
      } catch {
        return null; // a failing selector hides the anchor for this Frame
      }
    }
    if (base === null) return null;
    const out = this.#scratch;
    out.x = base.x + this.#offset.x;
    out.y = base.y + this.#offset.y;
    out.z = base.z + this.#offset.z;
    return out;
  }

  /** The Entity's World Position plus the offset (for the occlusion test), or null. */
  #entityPosition(entity: Entity): Readonly<Vec3> | null {
    const position = entity.transform?.position;
    if (position === undefined) return null;
    const out = this.#scratch;
    out.x = position.x + this.#offset.x;
    out.y = position.y + this.#offset.y;
    out.z = position.z + this.#offset.z;
    return out;
  }
}
