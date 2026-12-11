/**
 * The ui runtime (M05 contract §3–§12, §20.2): the Resource "ui". {@link createUiRuntime} composes
 * the parts, each created by its factory from {@link UiPartDeps}, and drives the per-Frame flush and
 * navigation; the engine reaches the attach/teardown seams through {@link uiRuntimeInternal}.
 *
 * Part factories (fixed by stream 0, filled by their streams): `createOverlay`, `createBindings`,
 * `createWriters`, `createTheme`, `createAnchors` (A); `createScreens`, `createToasts`,
 * `createDialogs`, `createLoadingScreen` (C); `createLocalization`, `createGlyphs` (D);
 * `createCaptionWidgets` (M14: `ui.subtitles`, `ui.soundCues`, loaded on first use).
 *
 * @module
 */

import type { Entity, QuerySpec, WorkQueue, World } from "@toyart/core";
import {
  type Anchor,
  type AnchorOptions,
  createAnchors,
  type UiAnchors,
  type UiProjector,
} from "./anchors/anchors.ts";
import type { BindOptions, Bound, QuerySelector, Selector } from "./bindings/bound.ts";
import { createBindings, type UiBindingsPart } from "./bindings/bindings_part.ts";
import type { UiCell } from "./bindings/cell.ts";
import { flushFrame, type UiFrameInfo, type UiFramePart } from "./bindings/flush.ts";
import { createUiSchedule, type UiScheduleRuntime } from "./bindings/schedule.ts";
import type { UiDocument, UiElement, UiNode } from "./dom/ui_dom.ts";
import { createWriters, type TextTarget, type UiWriters } from "./dom/writers.ts";
import { createGlyphs, type UiGlyphs, type UiGlyphsPart } from "./glyphs/ui_glyphs.ts";
import {
  createLocalization,
  type Localization,
  type MessageArgSelectors,
  type UiLocalizationPart,
} from "./localization/localization.ts";
import {
  createUiFonts,
  type FontDocument,
  type UiFonts,
  type UiFontsPart,
} from "./fonts/ui_fonts.ts";
import { defineToyIcon } from "./icons/toy_icon_element.ts";
import { createOverlay, type UiOverlay } from "./overlay/overlay.ts";
import type { OverlayLayerName, OverlaySlotName } from "./overlay/slot_names.ts";
import { createScreens, type ScreenStack, type UiScreensPart } from "./screens/screen_stack.ts";
import { createTheme, type UiTheme, type UiThemePart } from "./theme/theme_writer.ts";
import type { SoundCuesWidget, SubtitlesWidget } from "./widgets/caption_widget_types.ts";
import { createDialogs, type DialogOptions, type UiDialogsPart } from "./widgets/dialog.ts";
import { createCaptionWidgets, type UiCaptionWidgetsPart } from "./widgets/lazy_caption_widgets.ts";
import {
  createLoadingScreen,
  type LoadingProgress,
  type UiLoadingPart,
} from "./widgets/loading_screen.ts";
import type { SpeechHandle, SpeechOptions } from "./widgets/speech.ts";
import { createLazyToasts } from "./widgets/lazy_toasts.ts";
import type { UiToasts, UiToastsPart } from "./widgets/toast_types.ts";
import { createUiSounds, listenForUiConfirm, type UiSounds } from "./ui_sounds.ts";
import { createUiModuleLoads, registerModuleLoads, type UiModuleLoads } from "./ui_modules.ts";

export type {
  UiCoreDeps,
  UiPartDeps,
  UiRuntime,
  UiRuntimeContext,
  UiRuntimeInternal,
} from "./ui_runtime_types.ts";
import type {
  UiCoreDeps,
  UiPartDeps,
  UiRuntime,
  UiRuntimeContext,
  UiRuntimeInternal,
} from "./ui_runtime_types.ts";

/** The mutable {@link UiFrameInfo} of a runtime (double fields from the start). */
class FrameInfo implements UiFrameInfo {
  realDelta = 0.5;
  alpha = 0.5;
}

/** The composition of the parts (one per Game). */
class ComposedUiRuntime implements UiRuntime, UiRuntimeInternal {
  readonly schedule: UiScheduleRuntime;
  readonly document: UiDocument | null;
  /** `ui.sounds` (a field initializer, so it exists before the parts that emit on it). */
  readonly #sounds = createUiSounds();
  /** On-demand module loads (M22 §2.3), counted by the Work Queue `ui-modules`. */
  readonly #modules: UiModuleLoads = createUiModuleLoads();
  #removeConfirmListener: (() => void) | null = null;
  #reduceFlashing = false;
  readonly #world: World;
  readonly #overlay: UiOverlay;
  readonly #bindings: UiBindingsPart;
  readonly #writers: UiWriters;
  readonly #localization: UiLocalizationPart;
  readonly #theme: UiThemePart;
  readonly #anchors: UiAnchors;
  readonly #glyphs: UiGlyphsPart;
  readonly #screens: UiScreensPart;
  readonly #toasts: UiToastsPart;
  readonly #dialogs: UiDialogsPart;
  readonly #loading: UiLoadingPart;
  readonly #captions: UiCaptionWidgetsPart;
  readonly #fonts: UiFontsPart;
  /** Flush order of the parts (evaluate, read and write passes each walk it). */
  readonly #frameParts: readonly UiFramePart[];
  #flushes = 0;
  /** The Frame info handed to the parts, refilled every flush (no allocation, I14). */
  readonly #frame = new FrameInfo();
  /** Seconds of real time the flushes have seen (a typed array: adding allocates nothing, I14). */
  readonly #realTime = new Float64Array(1);

  constructor(context: UiRuntimeContext) {
    this.#world = context.world;
    registerModuleLoads(this, this.#modules);
    this.document = context.document;
    this.schedule = createUiSchedule();
    const core: UiCoreDeps = {
      ...context,
      schedule: this.schedule,
      ui: this,
      modules: this.#modules,
    };
    this.#overlay = createOverlay(core);
    const deps: UiPartDeps = { ...core, overlay: this.#overlay };
    this.#bindings = createBindings(deps);
    this.#writers = createWriters(deps);
    this.#localization = createLocalization(deps);
    this.#theme = createTheme(deps);
    this.#anchors = createAnchors(deps);
    this.#glyphs = createGlyphs(deps);
    this.#screens = createScreens(deps);
    this.#toasts = createLazyToasts(deps); // M22 §2.3: the toast code loads with the first toast
    this.#dialogs = createDialogs(deps);
    this.#loading = createLoadingScreen(deps);
    this.#captions = createCaptionWidgets(deps);
    this.#fonts = createUiFonts({
      document: context.document as FontDocument | null,
      readableFont: () => this.#theme.theme.readableFont,
    });
    this.#frameParts = [
      this.#bindings,
      this.#localization,
      this.#theme,
      this.#anchors,
      this.#glyphs,
      this.#screens,
      this.#toasts,
      this.#dialogs,
      this.#loading,
      this.#captions,
      this.#fonts,
      this.#overlay,
    ];
  }

  // ------------------------------------------------------------------ bindings (§3)

  bind<T>(selector: Selector<T>, options?: BindOptions<T>): Bound<T>;
  bind<T>(query: QuerySpec, selector: QuerySelector<T>, options?: BindOptions<T>): Bound<T>;
  bind<T>(
    first: Selector<T> | QuerySpec,
    second?: QuerySelector<T> | BindOptions<T>,
    third?: BindOptions<T>,
  ): Bound<T> {
    return typeof first === "function"
      ? this.#bindings.bind(first, second as BindOptions<T> | undefined)
      : this.#bindings.bind(first, second as QuerySelector<T>, third);
  }

  cell<T>(initial: T, options?: { readonly label?: string }): UiCell<T> {
    return this.#bindings.cell(initial, options);
  }

  get flushes(): number {
    return this.#flushes;
  }

  // ------------------------------------------------------------------ Overlay (§4)

  mount(slot: OverlaySlotName, node: UiNode, options?: { readonly order?: number }): () => void {
    return this.#overlay.mount(slot, node, options);
  }

  slot(slot: OverlaySlotName): UiElement | null {
    return this.#overlay.slot(slot);
  }

  layer(layer: OverlayLayerName): UiElement | null {
    return this.#overlay.layer(layer);
  }

  get attached(): boolean {
    return this.#overlay.attached;
  }

  get reduceMotion(): boolean {
    return this.#overlay.reduceMotion;
  }

  announce(text: string, options?: { readonly assertive?: boolean }): void {
    this.#overlay.announce(text, options);
  }

  // ------------------------------------------------------------------ writers and text (§5)

  text: UiWriters["text"] = (target, selector, options) =>
    this.#writers.text(target, selector, options);
  attribute: UiWriters["attribute"] = (target, name, selector, options) =>
    this.#writers.attribute(target, name, selector, options);
  toggleClass: UiWriters["toggleClass"] = (target, className, selector, options) =>
    this.#writers.toggleClass(target, className, selector, options);
  styleVariable: UiWriters["styleVariable"] = (target, property, selector, options) =>
    this.#writers.styleVariable(target, property, selector, options);
  hidden: UiWriters["hidden"] = (target, selector, options) =>
    this.#writers.hidden(target, selector, options);

  message(target: TextTarget, key: string, args?: MessageArgSelectors): Bound<number> {
    return this.#localization.message(target, key, args);
  }

  localize(root: UiElement): () => void {
    return this.#localization.localize(root);
  }

  get localization(): Localization {
    return this.#localization.localization;
  }

  // ------------------------------------------------------------------ theme, anchors, glyphs (§6, §7, §9)

  get theme(): UiTheme {
    return this.#theme.theme;
  }

  anchor(element: UiElement, options: AnchorOptions): Anchor {
    return this.#anchors.anchor(element, options);
  }

  get glyphs(): UiGlyphs {
    return this.#glyphs.glyphs;
  }

  // ------------------------------------------------------------------ Screens and widgets (§11, §12)

  get screens(): ScreenStack {
    return this.#screens.screens;
  }

  get lastActivation(): "pointer" | "keyboard" | "gamepad" | null {
    return this.#screens.lastActivation;
  }

  dialog(options: DialogOptions): Promise<string> {
    return this.#dialogs.dialog(options);
  }

  confirm(options: Omit<DialogOptions, "actions" | "cancelId">): Promise<boolean> {
    return this.#dialogs.confirm(options);
  }

  speech(entity: Entity, options: SpeechOptions): SpeechHandle {
    return this.#dialogs.speech(entity, options);
  }

  get toasts(): UiToasts {
    return this.#toasts.toasts;
  }

  get subtitles(): SubtitlesWidget {
    return this.#captions.subtitles;
  }

  get soundCues(): SoundCuesWidget {
    return this.#captions.soundCues;
  }

  get fonts(): UiFonts {
    return this.#fonts.fonts;
  }

  get sounds(): UiSounds {
    return this.#sounds;
  }

  // ------------------------------------------------------------------ internal seams (§20.2)

  attachOverlay(
    root: UiElement,
    window: { readonly customElements: CustomElementRegistry } | null,
  ): void {
    if (this.#overlay.attached) return;
    this.#overlay.attach(root);
    if (window !== null) defineToyIcon(window); // M22 §5.3: <toy-icon> once per window
    this.#glyphs.attach(root, window?.customElements ?? null);
    this.#screens.attachQueued();
    this.#overlay.attachQueuedMounts();
    this.#removeConfirmListener = listenForUiConfirm(root, this.#sounds);
    this.#writeReduceFlashing();
  }

  detachOverlay(): void {
    this.#removeConfirmListener?.();
    this.#removeConfirmListener = null;
    this.#screens.detach();
    this.#glyphs.detach();
    this.#overlay.detach();
  }

  setProjector(projector: UiProjector | null): void {
    this.#anchors.setProjector(projector);
  }

  setLoadingSource(read: () => Readonly<LoadingProgress> | null): void {
    this.#loading.setSource(read);
  }

  setLoadingTips(tips: readonly string[], intervalS: number): void {
    this.#loading.setTips(tips, intervalS);
  }

  setReduceMotion(on: boolean): void {
    this.#overlay.setReduceMotion(on);
  }

  setMenuRepeat(delayS: number, intervalS: number): void {
    this.#screens.setMenuRepeat(delayS, intervalS);
  }

  setReduceFlashing(on: boolean): void {
    this.#reduceFlashing = on;
    this.#writeReduceFlashing();
  }

  /** Writes `data-toy-reduce-flashing` on the attached Overlay root. */
  #writeReduceFlashing(): void {
    this.#overlay.root?.setAttribute("data-toy-reduce-flashing", String(this.#reduceFlashing));
  }

  pointerLockLost(cause: "player" | "engine"): void {
    this.#screens.pointerLockLost(cause);
  }

  fullscreenLeft(): void {
    this.#screens.fullscreenLeft();
  }

  windowBlurred(): void {
    this.#screens.windowBlurred();
  }

  flushFrame(): void {
    const time = this.#world.resource("time");
    const frame = this.#frame;
    frame.realDelta = time.realDelta;
    frame.alpha = time.alpha;
    this.#realTime[0] += time.realDelta;
    flushFrame(this.#frameParts, this.schedule, frame);
    this.#flushes += 1;
  }

  realTimeS(): number {
    return this.#realTime[0];
  }

  navigateFrame(): void {
    this.#screens.navigate(this.#world.resource("time"));
  }

  boundWrites(label: string): number {
    return this.#bindings.boundWrites(label);
  }

  captionWidgetsLoaded(): Promise<void> {
    return this.#captions.whenLoaded();
  }

  themeLoaded(): Promise<void> {
    return this.#theme.whenLoaded();
  }

  get fontsQueue(): WorkQueue {
    return this.#fonts.queue;
  }

  get modulesQueue(): WorkQueue {
    return this.#modules.queue;
  }

  dispose(): void {
    for (let i = this.#frameParts.length - 1; i >= 0; i--) this.#frameParts[i].dispose?.();
    this.detachOverlay();
    this.schedule.clear();
  }
}

/** Creates the ui runtime of one Game (the ui Plugin's Resource factory). */
export function createUiRuntime(context: UiRuntimeContext): UiRuntime {
  return new ComposedUiRuntime(context);
}

/** The engine-facing seams of a runtime created by createUiRuntime (TypeError for anything else). */
export function uiRuntimeInternal(ui: UiRuntime): UiRuntimeInternal {
  if (!(ui instanceof ComposedUiRuntime)) {
    throw new TypeError('uiRuntimeInternal: not the "ui" Resource createUiPlugin registers.');
  }
  return ui;
}
