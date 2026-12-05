/**
 * Sound Cue Indicators (A11Y-10; M14 contract §14.3): a ring of arrows in the `hud` layer that
 * point toward sounds. Loaded on first use through `lazy_caption_widgets.ts`, which validates
 * every call first.
 *
 * - An arrow sits on an ellipse inset 8 % from the screen edges at the cue's yaw (0 = ahead, up on
 *   screen; +π/2 = right) and points outward; its caption (a String Table key) shows under it.
 * - At most 8 at once (a ninth replaces the one closest to fading); each fades after
 *   `max(durationS, 1)` s of real time or on `end`, then its element is hidden and reused.
 * - Eight pooled elements; yaws are written in whole degrees from precomputed strings, so
 *   `update` and the flush allocate nothing while cues move. The ring is `aria-hidden`: subtitles
 *   and announcements carry the words.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import type { SoundCuesWidget } from "./caption_widget_types.ts";
import type { CaptionWidgetPart } from "./lazy_caption_widgets.ts";

/** Most indicators at once (TUNED). */
export const MAX_SOUND_CUES = 8;
/** Shortest time an indicator shows, s (TUNED). */
const SOUND_CUE_MIN_S = 1;
/** Fade-out time, s (matches the CSS transition). */
export const SOUND_CUE_FADE_S = 0.3;
/** Ellipse radius in % of the Overlay: 50 % minus the 8 % inset. */
const RING_RADIUS_PERCENT = 42;

/** Precomputed custom property values per whole degree (no number formatting per Frame). */
interface DegreeTables {
  readonly x: readonly string[];
  readonly y: readonly string[];
  readonly angle: readonly string[];
}

let degreeTables: DegreeTables | null = null;

/** The position and rotation strings of every whole degree (built once). */
function tables(): DegreeTables {
  if (degreeTables !== null) return degreeTables;
  const x: string[] = [];
  const y: string[] = [];
  const angle: string[] = [];
  for (let degree = 0; degree < 360; degree++) {
    const radians = degree * Math.PI / 180;
    x.push(`${(50 + RING_RADIUS_PERCENT * Math.sin(radians)).toFixed(2)}%`);
    y.push(`${(50 - RING_RADIUS_PERCENT * Math.cos(radians)).toFixed(2)}%`);
    angle.push(`${degree}deg`);
  }
  degreeTables = { x, y, angle };
  return degreeTables;
}

/** A yaw in radians as a whole degree 0..359. */
export function cueDegree(yaw: number): number {
  const degree = Math.round(yaw * 180 / Math.PI) % 360;
  return degree < 0 ? degree + 360 : degree;
}

/** One pooled indicator. */
interface CueSlot {
  /** The cue's id, or null when the slot is free. */
  id: number | null;
  degree: number;
  label: string | null;
  /** Seconds until the fade starts (Infinity: until `end`). */
  remaining: number;
  /** Seconds of fade left (0 while not fading). */
  fading: number;
  element: UiElement | null;
  arrowLabel: UiElement | null;
  positionDirty: boolean;
  labelDirty: boolean;
  stateDirty: boolean;
}

function freeSlot(): CueSlot {
  return {
    id: null,
    degree: 0,
    label: null,
    remaining: 0,
    fading: 0,
    element: null,
    arrowLabel: null,
    positionDirty: false,
    labelDirty: false,
    stateDirty: false,
  };
}

/** Creates the sound cue widget of one runtime (`enabled` from the facade). */
export function createSoundCues(
  deps: UiPartDeps,
  initiallyEnabled: boolean,
): CaptionWidgetPart<SoundCuesWidget> {
  let enabled = initiallyEnabled;
  const slots: CueSlot[] = Array.from({ length: MAX_SOUND_CUES }, freeSlot);
  let root: UiElement | null = null;
  let dirty = false;

  const removeLocale = deps.ui.localization.onChange(() => {
    for (const slot of slots) slot.labelDirty = slot.id !== null;
    dirty = true;
  });

  const find = (id: number): CueSlot | null => {
    for (let i = 0; i < slots.length; i++) if (slots[i].id === id) return slots[i];
    return null;
  };
  /** A free slot, else the active one closest to fading. */
  const take = (): CueSlot => {
    let best = slots[0];
    for (const slot of slots) {
      if (slot.id === null) return slot;
      const left = slot.remaining + slot.fading;
      if (left < best.remaining + best.fading) best = slot;
    }
    return best;
  };
  const release = (slot: CueSlot) => {
    slot.id = null;
    slot.remaining = 0;
    slot.fading = 0;
    slot.stateDirty = true;
    dirty = true;
  };

  const buildRoot = (): boolean => {
    if (root !== null) return true;
    const document = deps.document;
    const layer = deps.ui.layer("hud");
    if (document === null || layer === null) return false;
    root = document.createElement("div");
    root.setAttribute("class", "toy-sound-cues");
    root.setAttribute("aria-hidden", "true");
    for (const slot of slots) {
      const element = document.createElement("div");
      element.setAttribute("class", "toy-sound-cue");
      element.toggleAttribute("hidden", true);
      const arrow = document.createElement("span");
      arrow.setAttribute("class", "toy-sound-cue__arrow");
      const label = document.createElement("span");
      label.setAttribute("class", "toy-sound-cue__label");
      element.append(arrow, label);
      root.append(element);
      slot.element = element;
      slot.arrowLabel = label;
    }
    layer.append(root);
    return true;
  };

  const writeSlot = (slot: CueSlot) => {
    const element = slot.element!;
    if (slot.positionDirty) {
      const table = tables();
      element.style.setProperty("--toy-cue-x", table.x[slot.degree]);
      element.style.setProperty("--toy-cue-y", table.y[slot.degree]);
      element.style.setProperty("--toy-cue-angle", table.angle[slot.degree]);
      slot.positionDirty = false;
    }
    if (slot.labelDirty) {
      const label = slot.label;
      slot.arrowLabel!.textContent = label === null ? "" : deps.ui.localization.t(label);
      slot.arrowLabel!.toggleAttribute("hidden", label === null);
      slot.labelDirty = false;
    }
    if (slot.stateDirty) {
      element.toggleAttribute("hidden", slot.id === null);
      element.setAttribute("data-toy-state", slot.fading > 0 ? "leaving" : "visible");
      slot.stateDirty = false;
    }
  };

  const widget: SoundCuesWidget = {
    show(cue) {
      if (!enabled) return;
      const slot = find(cue.id) ?? take();
      const degree = cueDegree(cue.yaw);
      const label = cue.label ?? null;
      slot.positionDirty ||= slot.id !== cue.id || slot.degree !== degree;
      slot.labelDirty ||= slot.id !== cue.id || slot.label !== label;
      slot.id = cue.id;
      slot.degree = degree;
      slot.label = label;
      slot.remaining = Math.max(cue.durationS, SOUND_CUE_MIN_S);
      slot.fading = 0;
      slot.stateDirty = true;
      dirty = true;
    },
    update(id, yaw) {
      const slot = find(id);
      if (slot === null || !Number.isFinite(yaw)) return;
      const degree = cueDegree(yaw);
      if (degree === slot.degree) return;
      slot.degree = degree;
      slot.positionDirty = true;
      dirty = true;
    },
    end(id) {
      const slot = find(id);
      if (slot === null || slot.fading > 0) return;
      slot.remaining = 0;
      slot.fading = SOUND_CUE_FADE_S;
      slot.stateDirty = true;
      dirty = true;
    },
    setEnabled(on) {
      enabled = on;
      if (on) return;
      for (const slot of slots) if (slot.id !== null) release(slot);
    },
  };

  return {
    widget,
    evaluate(frame) {
      const delta = frame.realDelta;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        if (slot.id === null) continue;
        if (slot.fading > 0) {
          slot.fading -= delta;
          if (slot.fading <= 1e-9) release(slot);
        } else {
          slot.remaining -= delta;
          if (slot.remaining <= 1e-9) {
            slot.remaining = 0;
            slot.fading = SOUND_CUE_FADE_S;
            slot.stateDirty = true;
            dirty = true;
          }
        }
      }
    },
    write() {
      if (!dirty || !buildRoot()) return;
      for (let i = 0; i < slots.length; i++) writeSlot(slots[i]);
      dirty = false;
    },
    dispose() {
      removeLocale();
      root?.remove();
      root = null;
    },
  };
}
