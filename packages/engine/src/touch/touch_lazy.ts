/**
 * The touch glue (INP-10, INP-15, INP-16; M18 contract §12.3, §2.3): the one `import()` of the
 * lazy `@toyart/input/touch` runtime. It loads the runtime when touch controls become visible:
 * at start with `touchControls` "on" (or "auto" on a coarse pointer), else on the first touch on
 * the canvas while `touchControls` is "auto". Desktop Players never download it.
 *
 * Once loaded, the runtime follows the `perspective` Resource, re-lays on every change of the
 * Player's `input.touchLayout` setting, labels buttons with their Action's localized label, plays
 * the haptics `tick` on a button press while haptics are on, and turns Look Zone taps into
 * `touchTapped` through `renderer.pick` (`tap_to_interact.ts`). The touch layout Screen drives its
 * editing mode through {@link TouchGlue.edit}.
 *
 * Internal module: the browser Game handle installs it after `attachDevices`.
 *
 * @module
 */

import { getLogger, isToyArtError, type World } from "@toyart/core";
import { type Haptics, type InputOptions, touchControlsVisible } from "@toyart/input";
import type { TouchRuntime } from "@toyart/input/touch";
import type { Renderer } from "@toyart/render";
import { mountTouchCss, type UiRuntime } from "@toyart/ui";
import type { SettingsStore } from "../settings/settings_store.ts";
import { emitTouchTapped } from "./tap_to_interact.ts";

const log = getLogger("engine");

/** What the glue reads from the browser Game. */
export interface TouchGlueHost {
  readonly world: World;
  /** The canvas: floating sticks and zones read its touch pointers. */
  readonly canvas: HTMLElement;
  /** The Overlay's `touch` layer. */
  readonly layer: HTMLElement;
  readonly settings: SettingsStore;
  /** Labels (String Tables) and the Overlay the touch style sheet goes into (M18 §12.5). */
  readonly ui: Pick<UiRuntime, "localization" | "document" | "layer">;
  readonly renderer: Pick<Renderer, "pick"> | null;
  readonly haptics: Pick<Haptics, "supported" | "intensity" | "play"> | null;
  /** `matchMedia("(pointer: coarse)").matches`. */
  readonly isTouchDevice: boolean;
  /** Default: `import("@toyart/input/touch")` (tests pass the module directly). */
  readonly load?: () => Promise<typeof import("@toyart/input/touch")>;
}

/** Callbacks of the touch layout Screen while it edits the layout. */
export interface TouchEditHandlers {
  /** A control was picked up. */
  readonly onSelect: (controlId: string) => void;
  /** A drag ended at this centre (override space, before mirroring). */
  readonly onEdit: (controlId: string, x: number, y: number) => void;
}

/** The touch glue of one browser Game. */
export interface TouchGlue {
  /** The runtime once loaded, else null. */
  readonly runtime: TouchRuntime | null;
  /** Loads and attaches the runtime (once); resolves null after dispose or when loading failed. */
  load(): Promise<TouchRuntime | null>;
  /** Editing mode for the touch layout Screen (loads the runtime first); `end` leaves it. */
  edit(
    handlers: TouchEditHandlers,
  ): Promise<{ readonly runtime: TouchRuntime; end(): void } | null>;
  dispose(): void;
}

const glues = new WeakMap<World, TouchGlue>();

/** The touch glue of `world`'s browser Game, or undefined (headless Games have none). */
export function touchGlueOf(world: World): TouchGlue | undefined {
  return glues.get(world);
}

/** Installs the touch glue (see the module doc). */
export function installTouchGlue(host: TouchGlueHost): TouchGlue {
  const { world } = host;
  // The input Resource is the runtime class of `@toyart/input`; the touch entry takes it as such.
  const input = world.resource("input") as unknown as Parameters<
    typeof import("@toyart/input/touch")["attachTouchRuntime"]
  >[0];
  const options = input.options;
  let runtime: TouchRuntime | null = null;
  let loading: Promise<TouchRuntime | null> | null = null;
  let disposed = false;
  let editHandlers: TouchEditHandlers | null = null;
  let stopSettings = () => {};
  let removeCss = () => {};

  const attach = async (): Promise<TouchRuntime | null> => {
    const touch = await (host.load ?? (() => import("@toyart/input/touch")))();
    if (disposed) return null;
    let layouts;
    try {
      layouts = touch.resolveTouchLayouts(options.touchLayouts as InputOptions["touchLayouts"]);
    } catch (error) {
      logFailure(error); // TAE3021: the default layouts stand in
      layouts = touch.resolveTouchLayouts(undefined);
    }
    removeCss = mountTouchCss(host.ui);
    const perspective = world.resource("perspective");
    let touchLayout = host.settings.value.input.touchLayout;
    const attached = touch.attachTouchRuntime(input, host.layer, {
      perspective: perspective.current,
      follow: perspective,
      layouts,
      settings: touchLayout,
      tapSeconds: options.tapSeconds,
      onTap: (x, y) => emitTouchTapped(world.events, host.renderer, x, y),
      pointer: host.canvas,
      onButtonPress: () => {
        const haptics = host.haptics;
        if (haptics !== null && haptics.supported && haptics.intensity > 0) haptics.play("tick");
      },
      actionLabel: (action) => actionLabel(host.ui, action),
      onSelect: (id) => editHandlers?.onSelect(id),
      onEdit: (id, x, y) => editHandlers?.onEdit(id, x, y),
    });
    stopSettings = host.settings.onChange((value) => {
      if (value.input.touchLayout === touchLayout) return;
      touchLayout = value.input.touchLayout;
      attached.setOverrides(touchLayout);
    });
    runtime = attached;
    return attached;
  };

  const load = (): Promise<TouchRuntime | null> => {
    loading ??= attach().catch((error) => {
      logFailure(error);
      return null;
    });
    return loading;
  };

  // "auto" without a coarse pointer: the first touch on the canvas shows the controls.
  const onFirstTouch = (event: Event): void => {
    if ((event as PointerEvent).pointerType !== "touch") return;
    host.canvas.removeEventListener("pointerdown", onFirstTouch);
    void load();
  };
  if (touchControlsVisible(options.touchControls, host.isTouchDevice)) void load();
  else if (options.touchControls === "auto") {
    host.canvas.addEventListener("pointerdown", onFirstTouch);
  }

  const glue: TouchGlue = {
    get runtime() {
      return runtime;
    },
    load,
    async edit(handlers) {
      const loaded = await load();
      if (loaded === null || disposed) return null;
      editHandlers = handlers;
      loaded.setEditing(true);
      return {
        runtime: loaded,
        end() {
          if (editHandlers !== handlers) return;
          editHandlers = null;
          loaded.setEditing(false);
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      host.canvas.removeEventListener("pointerdown", onFirstTouch);
      stopSettings();
      removeCss();
      runtime?.detach();
      runtime = null;
      glues.delete(world);
    },
  };
  glues.set(world, glue);
  return glue;
}

/** Logs a failure: a ToyArtError as itself, anything else as text. */
function logFailure(error: unknown): void {
  log.error(isToyArtError(error) ? error : `Touch controls failed: ${String(error)}`);
}

/** The localized label of an Action (`action.<name>`, `engine.action.<name>`, else the name). */
function actionLabel(ui: Pick<UiRuntime, "localization">, action: string): string {
  const l10n = ui.localization;
  if (l10n.has(`action.${action}`)) return l10n.t(`action.${action}`);
  if (l10n.has(`engine.action.${action}`)) return l10n.t(`engine.action.${action}`);
  return action;
}
