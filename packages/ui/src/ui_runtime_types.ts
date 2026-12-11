/**
 * The types of the ui runtime (M05 contract §3–§12, §20.2): {@link UiRuntime} (the Resource "ui"),
 * the engine seams {@link UiRuntimeInternal}, what part factories receive ({@link UiPartDeps}) and
 * what createUiRuntime needs ({@link UiRuntimeContext}). Split from `ui_runtime.ts` (DEV-06), which
 * re-exports them.
 *
 * @module
 */

import type { Entity, QuerySpec, WorkQueue, World } from "@toyart/core";
import type { AssetRegistry } from "@toyart/assets";
import type { LoadingProgress } from "./widgets/loading_screen.ts";
import type { StyleState } from "@toyart/style";
import type { Anchor, AnchorOptions, UiProjector } from "./anchors/anchors.ts";
import type { BindOptions, Bound, QuerySelector, Selector } from "./bindings/bound.ts";
import type { UiCell } from "./bindings/cell.ts";
import type { UiSchedule, UiScheduleRuntime } from "./bindings/schedule.ts";
import type { UiDocument, UiElement, UiNode } from "./dom/ui_dom.ts";
import type { TextTarget, UiWriters } from "./dom/writers.ts";
import type { UiFonts } from "./fonts/ui_fonts.ts";
import type { UiGlyphs } from "./glyphs/ui_glyphs.ts";
import type { Localization, MessageArgSelectors } from "./localization/localization.ts";
import type { UiOverlay } from "./overlay/overlay.ts";
import type { OverlayLayerName, OverlaySlotName } from "./overlay/slot_names.ts";
import type { MenuInput } from "./screens/menu_input.ts";
import type { ScreenStack } from "./screens/screen_stack.ts";
import type { UiTheme } from "./theme/theme_writer.ts";
import type { UiPluginOptions } from "./ui_plugin.ts";
import type { SoundCuesWidget, SubtitlesWidget } from "./widgets/caption_widget_types.ts";
import type { DialogOptions } from "./widgets/dialog.ts";
import type { SpeechHandle, SpeechOptions } from "./widgets/speech.ts";
import type { UiToasts } from "./widgets/toast_types.ts";
import type { UiSounds } from "./ui_sounds.ts";
import type { UiModuleLoads } from "./ui_modules.ts";

/** What every part factory receives (M05 §20.2). */
export interface UiPartDeps {
  readonly world: World;
  /** The Menu Input: every read goes to the Menu Owner's Input (M20 §5). */
  readonly input: MenuInput;
  readonly style: StyleState;
  readonly assets: AssetRegistry;
  /** The container's document (browser), the `ui.document` fake (tests), or null headless. */
  readonly document: UiDocument | null;
  readonly schedule: UiScheduleRuntime;
  readonly overlay: UiOverlay;
  /** The ui options (implementation note in §20.2: parts read their options here). */
  readonly options: UiPluginOptions;
  /**
   * The composed runtime, for parts that use other parts (a toast announces, a Screen localizes).
   * Late-bound: call it from methods and flush hooks, never in a factory body.
   */
  readonly ui: UiRuntime;
  /** M22 §2.3: counts the runtime's on-demand module loads (the Work Queue `ui-modules`). */
  readonly modules: UiModuleLoads;
}

/** The deps of `createOverlay`, which every other part depends on. */
export type UiCoreDeps = Omit<UiPartDeps, "overlay">;

/** The Resource "ui": everything a Game's UI code uses. */
export interface UiRuntime extends UiWriters {
  /** A Bound Value over the World. */
  bind<T>(selector: Selector<T>, options?: BindOptions<T>): Bound<T>;
  /** A Bound Value over a Query (cached by spec; `world.query(spec)`). */
  bind<T>(query: QuerySpec, selector: QuerySelector<T>, options?: BindOptions<T>): Bound<T>;
  /** A UI cell (UI-owned state read by selectors). */
  cell<T>(initial: T, options?: { readonly label?: string }): UiCell<T>;
  /** Read/write callbacks for the current or next flush (§3.5). */
  readonly schedule: UiSchedule;
  /** Flushes run so far (one per Frame). */
  readonly flushes: number;
  /**
   * Appends `node` to the slot (after the nodes already there, or by ascending `order`, default 0).
   * Before the Overlay is attached the node is queued and attached with it; in a headless Game
   * without `ui.document` nothing is ever attached. Unknown slot: TAE9404. Returns an idempotent
   * unmount (which also drops a still-queued node).
   */
  mount(slot: OverlaySlotName, node: UiNode, options?: { readonly order?: number }): () => void;
  /** The slot element; null until the Overlay is attached. */
  slot(slot: OverlaySlotName): UiElement | null;
  /** A layer element; null until the Overlay is attached. */
  layer(layer: OverlayLayerName): UiElement | null;
  /** The container's ownerDocument (browser Games, from createGame on), the `ui.document` test fake, or null headless. */
  readonly document: UiDocument | null;
  /** True once the Overlay is attached (browser Games after start(); headless with `ui.document` from createGame on). */
  readonly attached: boolean;
  /** Reduced motion in effect (settings "on", or "system" + prefers-reduced-motion). Default false. */
  readonly reduceMotion: boolean;
  /** Writes the String Table message `key` formatted with the arguments (§5.2). */
  message(target: TextTarget, key: string, args?: MessageArgSelectors): Bound<number>;
  /** Translates every [data-toy-text] / [data-toy-label] / [data-toy-title] element under root (§10.5). */
  localize(root: UiElement): () => void;
  /** The UI Theme: CSS variables from the Style Vector or a pinned Style Preset (§6). */
  readonly theme: UiTheme;
  /** Moves `element` (mounted into the world layer by this call) to follow the Entity or the position. */
  anchor(element: UiElement, options: AnchorOptions): Anchor;
  /** Glyph Sets, the gamepad Glyph style and control labels (§9). */
  readonly glyphs: UiGlyphs;
  /** String Tables, the resolved locale and formatting (§10). */
  readonly localization: Localization;
  /** The Screen Stack: menus pushed over the Game (§11). */
  readonly screens: ScreenStack;
  /** How the last menu activation happened (§11.5): "gamepad" clicks carry no user activation. */
  readonly lastActivation: "pointer" | "keyboard" | "gamepad" | null;
  /** Pushes the built-in Screen "uiDialog"; resolves with the chosen action id (§12.1). */
  dialog(options: DialogOptions): Promise<string>;
  /** Yes/No dialog; resolves true for yes; No is focused and is the cancel. */
  confirm(options: Omit<DialogOptions, "actions" | "cancelId">): Promise<boolean>;
  /** Shows a typewriter speech bubble anchored over `entity` (§7.3). */
  speech(entity: Entity, options: SpeechOptions): SpeechHandle;
  /** Short non-modal notices in the `toast` layer, also announced (§12.2). */
  readonly toasts: UiToasts;
  /** Speaks `text` through the Overlay's persistent live regions (§12.2); never makes it visible. */
  announce(text: string, options?: { readonly assertive?: boolean }): void;
  /** Caption lines in the `bottom` slot (M14 §14.2); the widget code loads on the first `show`. */
  readonly subtitles: SubtitlesWidget;
  /** Sound Cue Indicators in the `hud` layer (M14 §14.3); the widget code loads on the first `show`. */
  readonly soundCues: SoundCuesWidget;
  /** The bundled fonts (M22 §4.4): `load(roles)`, `check(role)`, `failed`. */
  readonly fonts: UiFonts;
  /**
   * Emits when focus moves by navigation, a control activates, back is pressed, a Screen is pushed
   * or popped (M22 §15.3). The engine plays the Audio Feel `ui*` roles for them.
   */
  readonly sounds: UiSounds;
}

/** The engine-facing seams of a runtime (M05 §20.2); not for Game code. */
export interface UiRuntimeInternal {
  /** Writes the reduce-motion attribute, builds the structure, attaches queued Screens, then queued mounts. */
  attachOverlay(
    root: UiElement,
    window: { readonly customElements: CustomElementRegistry } | null,
  ): void;
  detachOverlay(): void;
  setProjector(projector: UiProjector | null): void;
  /** The only loading input; ui never reads LevelControl. */
  setLoadingSource(read: () => Readonly<LoadingProgress> | null): void;
  /** The loading tips (String Table keys) and the seconds between them (M22 §13.3); [] for none. */
  setLoadingTips(tips: readonly string[], intervalS: number): void;
  setReduceMotion(on: boolean): void;
  /** Menu hold-to-repeat delay and interval in seconds (settings v5, M22 §13.5). */
  setMenuRepeat(delayS: number, intervalS: number): void;
  /**
   * "Reduce flashing" (M18 settings, M22 §14): writes `data-toy-reduce-flashing` on the Overlay
   * root, which removes the HUD's opacity blinks.
   */
  setReduceFlashing(on: boolean): void;
  pointerLockLost(cause: "player" | "engine"): void;
  fullscreenLeft(): void;
  windowBlurred(): void;
  /** System `ui.flush`: one three-pass flush. */
  flushFrame(): void;
  /** Seconds of real time the flushes have seen (the sum of `time.realDelta`; `step` adds 0). */
  realTimeS(): number;
  /** System `ui.navigation`. */
  navigateFrame(): void;
  /** Watcher calls of every Bound with this label (automation). */
  boundWrites(label: string): number;
  /** Resolves once the caption widgets whose loading started (`ui.subtitles`, `ui.soundCues`) are ready. */
  captionWidgetsLoaded(): Promise<void>;
  /** Resolves once the UI Theme's lazy accessibility half (High Contrast, Player Colours) is ready. */
  themeLoaded(): Promise<void>;
  /** Font loads in flight (M22 §4.4): the engine registers it as the Work Queue `fonts`. */
  readonly fontsQueue: WorkQueue;
  /**
   * On-demand ui modules in flight (M22 §2.3): the ui Plugin registers it as the Work Queue
   * `ui-modules`; a browser Game waits for it before its first Frame.
   */
  readonly modulesQueue: WorkQueue;
  /** Teardown: Screens, contexts, holds, Bound Values, the Overlay structure. */
  dispose(): void;
}

/** What createUiRuntime needs from the World and the Game. */
export interface UiRuntimeContext {
  readonly world: World;
  /** The World's Menu Input (`resolveUiInput(world)`). */
  readonly input: MenuInput;
  readonly style: StyleState;
  readonly assets: AssetRegistry;
  readonly document: UiDocument | null;
  readonly options: UiPluginOptions;
}
