/**
 * The Overlay part of the ui runtime (`createOverlay`, UI-01, M05 contract §4): the fixed layers
 * and Overlay Slots on the Overlay root, the mount queue before attach, the root attributes
 * (`lang`, `data-toy-device`, `data-toy-touch-controls`, `data-toy-reduce-motion`) and the announcer.
 *
 * - `attach` writes `data-toy-reduce-motion` first (so a first Screen never bounces for a
 *   reduced-motion Player), then the other root attributes, `BASE_CSS` and the layers.
 * - Later root attribute changes are written in the flush's write pass, each only when it changed.
 * - Mounted elements are localized (`data-toy-text`, ...) when they reach the DOM; unmounting stops
 *   that.
 *
 * @module
 */

import type { UiElement, UiNode } from "../dom/ui_dom.ts";
import type { UiFrameInfo, UiFramePart } from "../bindings/flush.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiCoreDeps } from "../ui_runtime.ts";
import { createAnnouncer } from "./announcer.ts";
import { BASE_CSS } from "./base_css.ts";
import { buildOverlayStructure, type OverlayStructure } from "./overlay_structure.ts";
import {
  isOverlaySlotName,
  OVERLAY_SLOTS,
  type OverlayLayerName,
  type OverlaySlotName,
} from "./slot_names.ts";

/** The Overlay part. */
export interface UiOverlay extends UiFramePart {
  /** True once attach() built the structure. */
  readonly attached: boolean;
  /** The Overlay root while attached. */
  readonly root: UiElement | null;
  /** Reduced motion in effect (settings "on", or "system" + the media query). */
  readonly reduceMotion: boolean;
  mount(slot: OverlaySlotName, node: UiNode, options?: { readonly order?: number }): () => void;
  slot(slot: OverlaySlotName): UiElement | null;
  layer(layer: OverlayLayerName): UiElement | null;
  /** Writes the reduce-motion attribute, then builds the layers, slots, style and live regions. */
  attach(root: UiElement): void;
  /** Attaches the nodes mounted before attach (after queued Screens, M05 §20.2). */
  attachQueuedMounts(): void;
  /** Removes everything attach created. */
  detach(): void;
  setReduceMotion(on: boolean): void;
  announce(text: string, options?: { readonly assertive?: boolean }): void;
}

interface MountEntry {
  readonly slot: OverlaySlotName;
  readonly node: UiNode;
  readonly order: number;
  mounted: boolean;
  removed: boolean;
  /** Stops the localization of a mounted element. */
  stopLocalize: (() => void) | null;
}

/** True for an element (it has a tag name), as opposed to a Text node. */
function isElement(node: UiNode): node is UiElement {
  return "tagName" in node;
}

/** Creates the Overlay part of one runtime. */
export function createOverlay(deps: UiCoreDeps): UiOverlay {
  const announcer = createAnnouncer();
  const entries: MountEntry[] = [];
  let structure: OverlayStructure | null = null;
  let root: UiElement | null = null;
  let reduceMotion = false;
  let writtenReduceMotion = false;
  let writtenDevice = "";
  let writtenTouch = false;
  let writtenLang = "";

  const device = (): string => {
    const current = deps.input.device;
    return current === "none" ? deps.input.defaultDevice : current;
  };
  const touchControls = (): boolean => deps.input.defaultDevice === "touch";

  const insert = (entry: MountEntry) => {
    const target = structure?.slots.get(entry.slot);
    if (target === undefined || entry.removed) return;
    // Ascending `order`; equal orders keep mount order (the new node goes after them).
    let before: UiNode | null = null;
    for (const other of entries) {
      if (other === entry || !other.mounted || other.slot !== entry.slot) continue;
      if (other.order > entry.order) {
        before = other.node;
        break;
      }
    }
    target.insertBefore(entry.node, before);
    entry.mounted = true;
    if (isElement(entry.node)) entry.stopLocalize = deps.ui.localize(entry.node);
  };
  const unmountEntry = (entry: MountEntry) => {
    entry.stopLocalize?.();
    entry.stopLocalize = null;
    if (entry.mounted && "remove" in entry.node) (entry.node as { remove(): void }).remove();
    entry.mounted = false;
  };

  return {
    get attached() {
      return root !== null;
    },
    get root() {
      return root;
    },
    get reduceMotion() {
      return reduceMotion;
    },
    mount(slot, node, options) {
      if (!isOverlaySlotName(slot)) {
        throw uiErrors.unknownOverlaySlot({ slot: String(slot), slots: OVERLAY_SLOTS });
      }
      const entry: MountEntry = {
        slot,
        node,
        order: options?.order ?? 0,
        mounted: false,
        removed: false,
        stopLocalize: null,
      };
      // Keep entries sorted by order (stable), so insertion finds its neighbour by a linear walk.
      let index = entries.length;
      while (index > 0 && entries[index - 1].order > entry.order) index--;
      entries.splice(index, 0, entry);
      if (root !== null) insert(entry);
      return () => {
        if (entry.removed) return;
        entry.removed = true;
        entries.splice(entries.indexOf(entry), 1);
        unmountEntry(entry);
      };
    },
    slot: (name) => structure?.slots.get(name) ?? null,
    layer: (name) => structure?.layers.get(name) ?? null,
    attach(overlayRoot) {
      if (root !== null || deps.document === null) return;
      writtenReduceMotion = reduceMotion;
      overlayRoot.setAttribute("data-toy-reduce-motion", String(reduceMotion));
      overlayRoot.classList.add("toy-overlay");
      writtenLang = deps.ui.localization.locale;
      overlayRoot.setAttribute("lang", writtenLang);
      writtenDevice = device();
      overlayRoot.setAttribute("data-toy-device", writtenDevice);
      writtenTouch = touchControls();
      overlayRoot.setAttribute("data-toy-touch-controls", String(writtenTouch));
      structure = buildOverlayStructure(deps.document, BASE_CSS);
      overlayRoot.append(...structure.created);
      announcer.attach(structure.politeRegion, structure.assertiveRegion);
      root = overlayRoot;
    },
    attachQueuedMounts() {
      if (root === null) return;
      for (const entry of [...entries]) if (!entry.mounted) insert(entry);
    },
    detach() {
      for (const entry of entries) unmountEntry(entry);
      for (const node of structure?.created ?? []) node.remove();
      structure = null;
      announcer.attach(null, null);
      root = null;
    },
    setReduceMotion(on) {
      reduceMotion = on;
    },
    announce: (text, options) => announcer.announce(text, options),
    evaluate(frame: UiFrameInfo) {
      announcer.advance(frame);
    },
    write() {
      if (root === null) return;
      if (writtenReduceMotion !== reduceMotion) {
        writtenReduceMotion = reduceMotion;
        root.setAttribute("data-toy-reduce-motion", String(reduceMotion));
      }
      const lang = deps.ui.localization.locale;
      if (lang !== writtenLang) {
        writtenLang = lang;
        root.setAttribute("lang", lang);
      }
      const current = device();
      if (current !== writtenDevice) {
        writtenDevice = current;
        root.setAttribute("data-toy-device", current);
      }
      const touch = touchControls();
      if (touch !== writtenTouch) {
        writtenTouch = touch;
        root.setAttribute("data-toy-touch-controls", String(touch));
      }
      announcer.write();
    },
    dispose() {
      for (const entry of entries) entry.stopLocalize?.();
      entries.length = 0;
    },
  };
}
