/**
 * The loading screen (UI-14, M05 contract §12.5): "loading" exactly while the loading source
 * (engine glue: `LevelControl.progress`, Level loads after `start()`) returns non-null. After
 * 200 ms of real time it is shown as the `modal` slot's last child (above every Screen, with its
 * own backdrop), pushes the `blocked` Binding Context on every joined Local Player's Input (and
 * on Players who join while it shows, M20 §5), makes every Screen root `inert` and stops
 * menu navigation, and announces `engine.loading.title`. Once shown it stays at least 300 ms, then
 * hides when the source returns null: `blocked` released, `inert` removed, the top Screen
 * re-focused, `engine.loading.done` announced. Timers are counted in the flush by `realDelta` (no
 * timers; tests use `game.advance`). Ticks are not held for the extra visible time.
 *
 * Since M21 (§9.1) the source may name a Loading Phase (`LoadingProgress.phase`, a String Table
 * key such as `engine.loading.baking` or `engine.loading.warmingUp`); the default view shows its
 * text under the progress bar, and the screen stays up through the phases after the Assets
 * loaded.
 *
 * Since M22 (§13.3) the default view also shows the Level's display name
 * (`LoadingProgress.levelNameKey`) and one loading tip at a time: the engine's default Screens set
 * the tips (`setLoadingTips`, {@link LoadingTipCycle}); a tip changes every few seconds, or only
 * between loads with reduced motion. Its rules (`LOADING_CSS`) load with the first view.
 *
 * A Game replaces the view with `createGame({ ui: { loadingScreen: factory } })` (stacking,
 * `blocked` and `inert` still apply) or disables it with `loadingScreen: false`.
 *
 * @module
 */

import type { LoadProgress } from "@toyart/assets";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { PlayerContextHold } from "../screens/player_context_hold.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import type { UiPartDeps, UiRuntime } from "../ui_runtime.ts";
import { ensureLoadingCss } from "./loading_css.ts";
import { LoadingTipCycle } from "./loading_tip_cycle.ts";

/** What the loading source reports: Asset progress and, since M21 (§9.1), a Loading Phase. */
export interface LoadingProgress extends LoadProgress {
  /**
   * String Table key of the running Loading Phase after the Assets loaded (`engine.loading.baking`,
   * `engine.loading.warmingUp`); absent while Assets load.
   */
  readonly phase?: string;
  /** Since M22 (§13.3): String Table key of the loading Level's display name, when it has one. */
  readonly levelNameKey?: string;
}

/** A loading view built by a factory. */
export interface LoadingView {
  /** Called in the write pass whenever progress changed (fraction 0..1, items, bytes, phase). */
  update(progress: Readonly<LoadingProgress>): void;
  dispose(): void;
}

/** Builds a loading view into `element` (inside the modal slot). */
export type LoadingScreenFactory = (element: UiElement, ui: UiRuntime) => LoadingView;

/** The loading screen part. */
export interface UiLoadingPart extends UiFramePart {
  /** The only loading input (ui never reads LevelControl). */
  setSource(read: () => Readonly<LoadingProgress> | null): void;
  /** True while the loading view is shown. */
  readonly visible: boolean;
  /** The loading tips (String Table keys) and the seconds between them (M22 §13.3); [] for none. */
  setTips(tips: readonly string[], intervalS: number): void;
}

/** The default view: a {@link LoadingView} that also shows a loading tip. */
interface DefaultLoadingView extends LoadingView {
  /** Shows the tip `key` (null hides the tip row). */
  showTip(key: string | null): void;
}

/** True for the default view (it shows tips; a Game's view does not). */
function showsTips(view: LoadingView): view is DefaultLoadingView {
  return typeof (view as Partial<DefaultLoadingView>).showTip === "function";
}

/** Seconds of loading before the screen shows (TUNED). */
export const LOADING_SCREEN_DELAY_S = 0.2;
/** Seconds the screen stays at least once shown (TUNED). */
export const LOADING_SCREEN_MIN_VISIBLE_S = 0.3;

/**
 * The default view: a `.toy-loading` panel with a heading, the Level's display name, a progress
 * bar, the percentage, the Loading Phase's text and a tip row (`.toy-loading__tip`, hidden until
 * a tip shows).
 */
export function defaultLoadingView(element: UiElement, ui: UiRuntime): DefaultLoadingView {
  ensureLoadingCss(ui);
  const document = ui.document as UiDocument;
  const create = (tag: string, className: string) => {
    const created = document.createElement(tag);
    created.setAttribute("class", className);
    return created;
  };
  element.classList.add("toy-loading", "toy-panel");
  const title = create("h2", "toy-heading");
  title.id = screensInternal(ui.screens).nextId("toy-loading-title");
  title.setAttribute("data-toy-text", "engine.loading.title");
  title.append(ui.localization.t("engine.loading.title"));
  element.setAttribute("aria-labelledby", title.id);
  const bar = create("div", "toy-loading__bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", "0");
  bar.setAttribute("aria-labelledby", title.id);
  const fill = create("div", "toy-loading__fill");
  fill.setAttribute("aria-hidden", "true");
  bar.append(fill);
  const percent = create("p", "toy-text toy-loading__percent");
  const phase = create("p", "toy-text toy-loading__phase");
  phase.setAttribute("aria-live", "polite");
  const level = create("p", "toy-text toy-loading__level");
  level.setAttribute("hidden", "");
  const tip = create("p", "toy-text toy-loading__tip");
  tip.setAttribute("hidden", "");
  const tipIcon = document.createElement("toy-icon");
  tipIcon.setAttribute("name", "sparkles");
  tipIcon.setAttribute("aria-hidden", "true");
  const tipLabel = create("span", "toy-loading__tip-label");
  tipLabel.setAttribute("data-toy-text", "engine.loading.tip");
  const tipText = create("span", "toy-loading__tip-text");
  tip.append(tipIcon, tipLabel, tipText);
  element.append(title, level, bar, percent, phase, tip);
  let shown = -1;
  let shownPhase = "";
  let shownLevel = "";
  return {
    showTip(key) {
      tip.toggleAttribute("hidden", key === null);
      if (key === null) {
        tipText.removeAttribute("data-toy-text");
        tipText.replaceChildren();
        return;
      }
      tipText.setAttribute("data-toy-text", key);
      tipText.textContent = ui.localization.t(key);
      tipLabel.textContent = ui.localization.t("engine.loading.tip");
    },
    update(progress) {
      const levelKey = progress.levelNameKey ?? "";
      if (levelKey !== shownLevel) {
        shownLevel = levelKey;
        level.toggleAttribute("hidden", levelKey === "");
        if (levelKey === "") level.removeAttribute("data-toy-text");
        else level.setAttribute("data-toy-text", levelKey);
        level.textContent = levelKey === "" ? "" : ui.localization.t(levelKey);
      }
      const phaseKey = progress.phase ?? "";
      if (phaseKey !== shownPhase) {
        shownPhase = phaseKey;
        if (phaseKey === "") phase.removeAttribute("data-toy-text");
        else phase.setAttribute("data-toy-text", phaseKey);
        phase.textContent = phaseKey === "" ? "" : ui.localization.t(phaseKey);
      }
      const fraction = Number.isFinite(progress.fraction)
        ? Math.min(1, Math.max(0, progress.fraction))
        : 0;
      const value = Math.round(fraction * 100);
      if (value === shown) return;
      shown = value;
      bar.setAttribute("aria-valuenow", String(value));
      bar.style.setProperty("--toy-bar-value", String(value / 100));
      percent.textContent = ui.localization.t("engine.loading.progress", { fraction: value / 100 });
    },
    dispose() {},
  };
}

/** Creates the loading screen part of one runtime. */
export function createLoadingScreen(deps: UiPartDeps): UiLoadingPart {
  const factory = deps.options.loadingScreen;
  let source: () => Readonly<LoadingProgress> | null = () => null;
  let progress: Readonly<LoadingProgress> | null = null;
  let updated: Readonly<LoadingProgress> | null = null;
  let loadingFor = 0;
  let visibleFor = 0;
  /** What the write pass must do: show, hide, or nothing. */
  let pending: "show" | "hide" | null = null;
  let host: UiElement | null = null;
  let view: LoadingView | null = null;
  let blocking: PlayerContextHold | null = null;
  const tips = new LoadingTipCycle();
  /** The tip changed since the view last showed one. */
  let tipChanged = false;

  const show = () => {
    const document = deps.document;
    const slot = deps.overlay.slot("modal");
    if (document === null || slot === null) return;
    host = document.createElement("div");
    host.setAttribute("data-toy-loading", "");
    const backdrop = document.createElement("div");
    backdrop.setAttribute("class", "toy-backdrop");
    backdrop.setAttribute("aria-hidden", "true");
    const panel = document.createElement("section");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-busy", "true");
    host.append(backdrop, panel);
    slot.append(host);
    view = (factory === undefined || factory === false ? defaultLoadingView : factory)(
      panel,
      deps.ui,
    );
    tips.start();
    tipChanged = true;
    blocking = new PlayerContextHold(deps.input, deps.input.owner, "blocked", "ui.loading", true);
    screensInternal(deps.ui.screens).setLoadingBlock(host);
    deps.ui.announce(deps.ui.localization.t("engine.loading.title"));
  };
  const hide = () => {
    view?.dispose();
    view = null;
    host?.remove();
    host = null;
    blocking?.release();
    blocking = null;
    const screens = screensInternal(deps.ui.screens);
    screens.setLoadingBlock(null);
    screens.refocusTop();
    deps.ui.announce(deps.ui.localization.t("engine.loading.done"));
  };

  return {
    setSource(read) {
      source = read;
    },
    get visible() {
      return host !== null;
    },
    setTips(keys, intervalS) {
      tips.set(keys, intervalS);
      tipChanged = true;
    },
    evaluate(frame) {
      if (factory === false || !deps.overlay.attached) return;
      progress = source();
      if (host === null) {
        loadingFor = progress === null ? 0 : loadingFor + frame.realDelta;
        if (progress !== null && loadingFor + 1e-9 >= LOADING_SCREEN_DELAY_S) pending = "show";
        return;
      }
      blocking?.sync();
      visibleFor += frame.realDelta;
      if (tips.advance(frame, deps.overlay.reduceMotion)) tipChanged = true;
      if (progress === null && visibleFor + 1e-9 >= LOADING_SCREEN_MIN_VISIBLE_S) pending = "hide";
    },
    write() {
      if (pending === "show") {
        show();
        visibleFor = 0;
        updated = null;
      } else if (pending === "hide") {
        hide();
        loadingFor = 0;
      }
      pending = null;
      if (view !== null && progress !== null && progress !== updated) {
        updated = progress;
        view.update(progress);
      }
      if (view !== null && tipChanged) {
        tipChanged = false;
        if (showsTips(view)) view.showTip(tips.current);
      }
    },
    dispose() {
      if (host !== null) hide();
    },
  };
}
