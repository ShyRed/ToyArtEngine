/**
 * Applying the M18 accessibility settings (A11Y-02, -03, -07, -08, -09; contract §3, §13): each
 * field drives an engine knob directly (ADR 0121).
 *
 * | Field                | Applied to                                                            |
 * | -------------------- | --------------------------------------------------------------------- |
 * | `textScale`          | `ui.theme.textScale`                                                  |
 * | `colorVision`        | Style Layer `colorVision.<mode>` (lazy) and `ui.theme.colorVision`    |
 * | `highContrast`       | `ui.theme.highContrast`; `renderer.accessibility` outline scale 2, floor 1 |
 * | `reduceFlashing`     | `renderer.accessibility` flash intensity and bloom × 0.5; HUD blinks off |
 * | `holdToToggle`       | `input.toggleMode` of every Local Player (slots 1–3 also on join)     |
 * | `gameSpeed`          | `time.assistScale` while offline; 1 in a Room (TAE9049 at info)       |
 * | `jumpAssist`         | `physics.assists` { coyoteTimeScale 2, jumpBufferScale 1.5 }          |
 * | `aimAssist`          | `game.targetAssist.alwaysOn`                                          |
 * | `menuRepeatDelayS`, `menuRepeatIntervalS` | the ui navigation's hold-to-repeat (M22 §13.5) |
 *
 * Targets the store attaches without (headless Games have no renderer, test doubles lack the
 * newer members) apply nothing. `game.*` targets come through the `gameLink` Resource, which
 * `createGame` fills after the store attached: a field applied before that waits in
 * {@link GameLinkedFields} and is applied on the first Frame after the link (`sync`).
 *
 * Internal module of the applier (`apply_settings.ts`).
 *
 * @module
 */

import { getLogger, type TimeControl } from "@toyart/core";
import { DEFAULT_PHYSICS_ASSISTS, type PhysicsAssists } from "@toyart/physics";
import type { RenderAccessibility } from "@toyart/render";
import type { ColorVisionMode, StyleLayer, StyleState } from "@toyart/style";
import type { UiRuntime, UiRuntimeInternal, UiTheme } from "@toyart/ui";
import type { FrameRateCap } from "../frame_rate/frame_rate_cap.ts";
import type { FieldApplier } from "./settings_field_applier.ts";
import { DEFAULT_SETTINGS, type SettingsDocument } from "./settings_format.ts";
import { gameSpeedErrors } from "./game_speed_errors.ts";

/** The Physics Assists while Jump Assist is on (M18 §13.6). */
export const JUMP_ASSIST: PhysicsAssists = /* @__PURE__ */ Object.freeze({
  coyoteTimeScale: 2,
  jumpBufferScale: 1.5,
});

/** Renderer knob values of High Contrast and Reduce Flashing (on, off). */
const HIGH_CONTRAST_OUTLINE_SCALE = 2;
const HIGH_CONTRAST_OUTLINE_FLOOR = 1;
const REDUCE_FLASHING_SCALE = 0.5;

/** What the accessibility appliers read from the Game handle (`gameLink`), all optional. */
export interface SettingsGameTargets {
  readonly targetAssist?: { alwaysOn: boolean };
  /** Browser Games only (`game.frameRate`, M18 §7). */
  readonly frameRate?: {
    cap: FrameRateCap;
    /** The Game's `createGame({ frameRateCap })`, applied while the setting is `auto`. */
    readonly optionCap?: FrameRateCap;
  };
  readonly room?: {
    readonly status: string;
    onChange(listener: () => void): () => void;
  };
}

/** The `gameLink` Resource as the appliers read it. */
export interface SettingsGameLink {
  readonly game: SettingsGameTargets | null;
}

/** The targets of the accessibility appliers (members of `SettingsTarget`). */
export interface AccessibilitySettingsTargets {
  readonly ui: UiRuntime;
  readonly style: StyleState;
  readonly input: unknown;
  readonly renderer?: { readonly accessibility?: RenderAccessibility };
  /** Core `time` (Game Speed). */
  readonly time?: Pick<TimeControl, "assistScale">;
  /** The `physics` Resource (Jump Assist). */
  readonly physics?: { assists: PhysicsAssists };
  /** The `gameLink` Resource (aim assist, the Room status for Game Speed, the frame rate cap). */
  readonly gameLink?: SettingsGameLink;
  /** The `localPlayers` Resource (M20): Hold to Toggle reaches the Inputs of slots 1–3 too. */
  readonly localPlayers?: { input(slot: number): object | null };
}

/** The highest extra Local Player slot (slot 0 is `target.input`). */
const LAST_SLOT = 3;

/** True while the Game is in (or joining) a Room: Game Speed is offline only (I3). */
export function inRoom(game: SettingsGameTargets | null): boolean {
  return isRoomStatusOnline(game?.room?.status);
}

/** True for a Room status other than offline, idle or closed (absent: offline). */
export function isRoomStatusOnline(status: string | undefined): boolean {
  return status !== undefined && status !== "offline" && status !== "idle" && status !== "closed";
}

/**
 * Fields that need the Game handle: applied at once when `gameLink` is filled, else remembered
 * and applied by {@link GameLinkedFields.sync} on the first Frame after the link. Once linked it
 * re-applies Game Speed whenever the Room status changes.
 */
export class GameLinkedFields {
  readonly #link: SettingsGameLink | undefined;
  readonly #pending = new Set<FieldApplier>();
  #roomWatch: (() => void) | null = null;
  #watched = false;

  constructor(link: SettingsGameLink | undefined) {
    this.#link = link;
  }

  /** The linked Game, or null (remembers `field` for later when not linked yet). */
  game(field: FieldApplier): SettingsGameTargets | null {
    const game = this.#link?.game ?? null;
    if (game === null && this.#link !== undefined) this.#pending.add(field);
    return game;
  }

  /**
   * Per Frame: once the Game is linked, applies the waiting fields (`apply` reads the current
   * document) and starts watching the Room status (`onRoomChange`). Allocation-free when nothing
   * waits.
   */
  sync(apply: (field: FieldApplier) => void, onRoomChange: () => void): void {
    const game = this.#link?.game ?? null;
    if (game === null) return;
    if (!this.#watched) {
      this.#watched = true;
      this.#roomWatch = game.room?.onChange(onRoomChange) ?? null;
    }
    if (this.#pending.size === 0) return;
    const fields = [...this.#pending];
    this.#pending.clear();
    for (const field of fields) apply(field);
  }

  dispose(): void {
    this.#roomWatch?.();
    this.#roomWatch = null;
    this.#pending.clear();
  }
}

/**
 * The colour vision part: the pushed layer and the lazy layer data. The UI side (the Player
 * Colours of `ui.theme.colorVision`) follows the world palette: it switches when the mode's layer
 * is in place, so a layer that fails to load (a chunk load error, a conflicting registration of
 * the reserved id) leaves both sides on the mode that was applied before (with a warning) instead
 * of switching the UI alone. The next change of the setting tries again.
 */
class ColorVisionLayers {
  readonly #style: StyleState;
  readonly #setTheme: (mode: ColorVisionMode) => void;
  #layer: StyleLayer | null = null;
  #wanted: ColorVisionMode = "off";
  /** The mode both sides show now. */
  #applied: ColorVisionMode = "off";
  #loading: Promise<void> = Promise.resolve();

  constructor(style: StyleState, setTheme: (mode: ColorVisionMode) => void) {
    this.#style = style;
    this.#setTheme = setTheme;
  }

  /** Resolves when the last requested mode's layer is pushed (or released). */
  settled(): Promise<void> {
    return this.#loading;
  }

  set(mode: ColorVisionMode): void {
    this.#wanted = mode;
    if (mode === "off") {
      this.#release();
      this.#show("off");
      return;
    }
    this.#loading = import("./color_vision_layer_push.ts").then((module) => {
      if (this.#wanted !== mode || (this.#applied === mode && this.#layer !== null)) return;
      // Push before releasing the previous mode's layer: a failed push keeps it.
      const layer = module.pushColorVisionLayer(this.#style, mode);
      this.#release();
      this.#layer = layer;
      this.#show(mode);
    }).catch((error) => {
      getLogger("engine").warn(
        `colour vision layer ${mode}: ${String(error)}; keeping "${this.#applied}"`,
      );
    });
  }

  #show(mode: ColorVisionMode): void {
    this.#applied = mode;
    this.#setTheme(mode);
  }

  #release(): void {
    if (this.#layer !== null && !this.#layer.released) this.#layer.release();
    this.#layer = null;
  }

  dispose(): void {
    this.#wanted = "off";
    this.#release();
  }
}

/** The accessibility appliers of one attached Game plus their lifecycle. */
export interface AccessibilityAppliers {
  readonly fields: readonly FieldApplier[];
  /** The Game Speed field (re-applied when the Room status changes). */
  readonly gameSpeed: FieldApplier;
  readonly linked: GameLinkedFields;
  /** Per Frame: gives Local Players who joined since the last Frame the Hold to Toggle mode. */
  syncSlots(): void;
  /** Resolves when the lazy colour vision layer of the last change is in place. */
  settled(): Promise<void>;
  dispose(): void;
}

/** Creates the accessibility field appliers for `target`. */
export function accessibilityFieldAppliers(
  target: AccessibilitySettingsTargets,
): AccessibilityAppliers {
  const log = getLogger("engine");
  const { ui, renderer } = target;
  const knobs = renderer?.accessibility;
  const linked = new GameLinkedFields(target.gameLink);
  // The M18 members are optional here: test doubles of older shapes lack them.
  const theme = ui.theme as Partial<UiTheme>;
  const colorVision = new ColorVisionLayers(target.style, (mode) => {
    if ("colorVision" in theme) theme.colorVision = mode;
  });
  const toggleInput = target.input as { toggleMode?: boolean };
  let toggleMode = false;
  /** Writes the Hold to Toggle mode to the Inputs of slots 1–3 that differ (no allocation). */
  const syncSlots = () => {
    const localPlayers = target.localPlayers;
    if (localPlayers === undefined) return;
    for (let slot = 1; slot <= LAST_SLOT; slot++) {
      const input = localPlayers.input(slot) as { toggleMode?: boolean } | null;
      if (input !== null && "toggleMode" in input && input.toggleMode !== toggleMode) {
        input.toggleMode = toggleMode;
      }
    }
  };
  const defaults = DEFAULT_SETTINGS.accessibility;
  const reset = (patch: Partial<SettingsDocument["accessibility"]>) => ({ accessibility: patch });
  // M22 §13.5: the two menu repeat fields drive one seam; each field keeps its half here. The
  // composed ui runtime carries the seam itself; test doubles without it apply nothing.
  const repeat = new Float64Array([defaults.menuRepeatDelayS, defaults.menuRepeatIntervalS]);
  const menuRepeat = ui as UiRuntime & Partial<Pick<UiRuntimeInternal, "setMenuRepeat">>;
  const applyMenuRepeat = () => {
    if (typeof menuRepeat.setMenuRepeat === "function") {
      menuRepeat.setMenuRepeat(repeat[0], repeat[1]);
    }
  };

  const gameSpeed: FieldApplier = {
    field: "accessibility.gameSpeed",
    read: (document) => document.accessibility.gameSpeed,
    apply(value) {
      const time = target.time;
      if (time === undefined) return;
      const speed = value as number;
      const game = linked.game(gameSpeed);
      if (inRoom(game)) {
        time.assistScale = 1;
        if (speed !== 1) {
          const message = gameSpeedErrors.gameSpeedOfflineOnly({ gameSpeed: speed });
          log.info(message.message, { code: message.code });
        }
      } else {
        time.assistScale = speed;
      }
    },
    reset: reset({ gameSpeed: defaults.gameSpeed }),
  };

  const aimAssist: FieldApplier = {
    field: "accessibility.aimAssist",
    read: (document) => document.accessibility.aimAssist,
    apply(value) {
      const assist = linked.game(aimAssist)?.targetAssist;
      if (assist !== undefined) assist.alwaysOn = value as boolean;
    },
    reset: reset({ aimAssist: defaults.aimAssist }),
  };

  const fields: FieldApplier[] = [
    {
      field: "accessibility.textScale",
      read: (document) => document.accessibility.textScale,
      apply(value) {
        if ("textScale" in theme) theme.textScale = value as number;
      },
      reset: reset({ textScale: defaults.textScale }),
    },
    {
      field: "accessibility.colorVision",
      read: (document) => document.accessibility.colorVision,
      apply(value) {
        const mode = value as ColorVisionMode;
        colorVision.set(mode); // the UI Theme follows once the layer is in place
      },
      reset: reset({ colorVision: defaults.colorVision }),
    },
    {
      field: "accessibility.highContrast",
      read: (document) => document.accessibility.highContrast,
      apply(value) {
        const on = value as boolean;
        if ("highContrast" in theme) theme.highContrast = on;
        if (knobs === undefined) return;
        knobs.outlineScale = on ? HIGH_CONTRAST_OUTLINE_SCALE : 1;
        knobs.outlineOpacityFloor = on ? HIGH_CONTRAST_OUTLINE_FLOOR : 0;
      },
      reset: reset({ highContrast: defaults.highContrast }),
    },
    {
      field: "accessibility.reduceFlashing",
      read: (document) => document.accessibility.reduceFlashing,
      apply(value) {
        // M22 §14: the HUD drops its reduced-motion blinks (absent on ui test doubles).
        (ui as Partial<UiRuntimeInternal>).setReduceFlashing?.(value === true);
        if (knobs === undefined) return;
        const scale = value === true ? REDUCE_FLASHING_SCALE : 1;
        knobs.flashIntensityScale = scale;
        knobs.bloomScale = scale;
      },
      reset: reset({ reduceFlashing: defaults.reduceFlashing }),
    },
    {
      field: "accessibility.holdToToggle",
      read: (document) => document.accessibility.holdToToggle,
      apply(value) {
        // The input runtime's hold-to-toggle seam (M18 §13.6; absent on test doubles), on slot
        // 0 and every joined Local Player; later joins get it from syncSlots on the next Frame.
        toggleMode = value === true;
        if ("toggleMode" in toggleInput) toggleInput.toggleMode = toggleMode;
        syncSlots();
      },
      reset: reset({ holdToToggle: defaults.holdToToggle }),
    },
    gameSpeed,
    {
      field: "accessibility.jumpAssist",
      read: (document) => document.accessibility.jumpAssist,
      apply(value) {
        if (target.physics !== undefined) {
          target.physics.assists = value === true ? JUMP_ASSIST : DEFAULT_PHYSICS_ASSISTS;
        }
      },
      reset: reset({ jumpAssist: defaults.jumpAssist }),
    },
    aimAssist,
    {
      field: "accessibility.menuRepeatDelayS",
      read: (document) => document.accessibility.menuRepeatDelayS,
      apply(value) {
        repeat[0] = value as number;
        applyMenuRepeat();
      },
      reset: reset({ menuRepeatDelayS: defaults.menuRepeatDelayS }),
    },
    {
      field: "accessibility.menuRepeatIntervalS",
      read: (document) => document.accessibility.menuRepeatIntervalS,
      apply(value) {
        repeat[1] = value as number;
        applyMenuRepeat();
      },
      reset: reset({ menuRepeatIntervalS: defaults.menuRepeatIntervalS }),
    },
  ];

  return {
    fields,
    gameSpeed,
    linked,
    syncSlots,
    settled: () => colorVision.settled(),
    dispose() {
      linked.dispose();
      colorVision.dispose();
    },
  };
}
