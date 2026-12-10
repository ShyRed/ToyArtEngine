/**
 * Browser UI wiring (M05 §16.1, §16.3): attaches the ui runtime's Overlay to the Overlay root,
 * sets the `UiProjector`, builds the `KeyboardScope` that `attachDevices` receives, reserves the
 * engine's debug keys in `input.bindings`, and feeds `openOn` its pointer-lock, fullscreen and
 * window-blur sources (an exit the engine causes itself is reported as such, §11.2). The dev
 * hotkeys of the engine tool panels live in `dev_keys.ts` (M22 §12.3).
 *
 * Everything DOM-shaped is injected (structural types), so `ui_wiring_test.ts` runs it on fakes.
 *
 * Internal module: the browser Game handle calls {@link attachUiWiring} in start(), right after the
 * Overlay root exists.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { KeyboardScope } from "@toyart/input";
import {
  type OverlayLayerName,
  type UiElement,
  type UiProjector,
  type UiRuntime,
  uiRuntimeInternal,
} from "@toyart/ui";

/** Event listener registration, as on `window` and `document`. */
export interface ListenerTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/** The part of `document` the wiring reads (pointer lock and fullscreen state). */
export interface WiringDocument extends ListenerTarget {
  readonly pointerLockElement?: unknown;
  readonly fullscreenElement?: unknown;
  exitPointerLock?(): void;
}

/** The part of `window` the wiring uses. */
export interface WiringWindow extends ListenerTarget {
  readonly customElements?: CustomElementRegistry;
}

/** What {@link attachUiWiring} needs. */
export interface UiWiringOptions {
  readonly world: World;
  /** The runtime to attach; default the World's Resource "ui" (tests pass a detached one). */
  readonly ui?: UiRuntime;
  /** The Overlay root the engine created (M01), already inside the container. */
  readonly root: UiElement;
  /** The Game's container: decides whether a pointer lock or fullscreen element is this Game's. */
  readonly container: { contains(node: never): boolean };
  readonly window: WiringWindow | null;
  readonly document: WiringDocument | null;
  /** The projector over the started renderer (null: anchors stay hidden). */
  readonly projector: UiProjector | null;
  /** Resolved `debug`: F3 and F4 are reserved for the profiler panel and the physics view. */
  readonly debugKeys: boolean;
  /** `editor: true`: F1 is reserved for the editor. */
  readonly editor: boolean;
}

/** The attached wiring of one browser Game. */
export interface UiWiring {
  /** This Game's `modal` and `dev` layers, for `attachDevices` (§8.7). */
  readonly keyboardScope: KeyboardScope;
  /** A layer element of the attached Overlay. */
  layer(name: OverlayLayerName): UiElement;
  /** Exits this Game's pointer lock as an engine-caused exit (the dev console opening), §11.2. */
  exitPointerLock(): void;
  /** Removes every listener and reservation, unsets the projector and detaches the Overlay. */
  detach(): void;
}

/** True when `node` is this container or inside it (null and non-nodes are not). */
function insideContainer(container: { contains(node: never): boolean }, node: unknown): boolean {
  if (node === null || node === undefined || typeof node !== "object") return false;
  return container.contains(node as never);
}

/** Attaches the Overlay and the engine-side UI sources of one browser Game. */
export function attachUiWiring(options: UiWiringOptions): UiWiring {
  const { world, container, document, window } = options;
  const ui: UiRuntime = options.ui ?? world.resource("ui");
  const internal = uiRuntimeInternal(ui);
  const input = world.resource("input");

  internal.attachOverlay(
    options.root,
    window?.customElements === undefined ? null : { customElements: window.customElements },
  );
  internal.setProjector(options.projector);

  const releases: (() => void)[] = [];
  if (options.debugKeys) {
    releases.push(input.bindings.reserve("F3", "debugOverlay"));
    releases.push(input.bindings.reserve("F4", "physicsDebug"));
  }
  if (options.editor) releases.push(input.bindings.reserve("F1", "editor"));

  // Pointer lock: openOn opens its Screen only for an exit the Player caused (§11.2).
  let lockedHere = insideContainer(container, document?.pointerLockElement);
  let engineExit = false;
  const onPointerLockChange = () => {
    const element = document?.pointerLockElement ?? null;
    if (element !== null) {
      lockedHere = insideContainer(container, element);
      return;
    }
    if (!lockedHere) return;
    lockedHere = false;
    const cause = engineExit ? "engine" : "player";
    engineExit = false;
    internal.pointerLockLost(cause);
  };
  // Fullscreen: the container, an ancestor of it (the page) or an element inside it.
  const fullscreenIsOurs = (element: unknown) =>
    insideContainer(container, element) ||
    (element !== null && typeof element === "object" &&
      typeof (element as { contains?: unknown }).contains === "function" &&
      (element as { contains(node: unknown): boolean }).contains(container));
  let fullscreenHere = fullscreenIsOurs(document?.fullscreenElement ?? null);
  const onFullscreenChange = () => {
    const element = document?.fullscreenElement ?? null;
    if (element !== null) {
      fullscreenHere = fullscreenIsOurs(element);
      return;
    }
    if (!fullscreenHere) return;
    fullscreenHere = false;
    internal.fullscreenLeft();
  };
  const onBlur = () => internal.windowBlurred();
  document?.addEventListener("pointerlockchange", onPointerLockChange);
  document?.addEventListener("fullscreenchange", onFullscreenChange);
  window?.addEventListener("blur", onBlur);

  let attached = true;
  return {
    keyboardScope: {
      menuLayer: () => ui.layer("modal") as unknown as Element | null,
      devLayer: () => ui.layer("dev") as unknown as Element | null,
    },
    layer(name) {
      const element = ui.layer(name);
      if (element === null) throw new Error(`the Overlay has no "${name}" layer (not attached)`);
      return element;
    },
    exitPointerLock() {
      if (!lockedHere || document?.exitPointerLock === undefined) return;
      engineExit = true;
      document.exitPointerLock();
    },
    detach() {
      if (!attached) return;
      attached = false;
      document?.removeEventListener("pointerlockchange", onPointerLockChange);
      document?.removeEventListener("fullscreenchange", onFullscreenChange);
      window?.removeEventListener("blur", onBlur);
      for (let i = releases.length - 1; i >= 0; i--) releases[i]();
      internal.setProjector(null);
      internal.detachOverlay();
    },
  };
}
