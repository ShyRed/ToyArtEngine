/**
 * The default loading view (UI-14, M05 contract §12.5; M21 §9.1 phases; M22 §13.3 Level name and
 * tips): a `.toy-loading` panel built into the modal slot by the loading screen part. This module
 * and its rules (`LOADING_CSS`) load on demand (M22 §2.3): the part starts the import when the
 * engine sets the loading source, and shows the screen once the view is in.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import type { UiRuntime } from "../ui_runtime_types.ts";
import { ensureLoadingCss } from "./loading_css.ts";
import type { DefaultLoadingView } from "./loading_screen.ts";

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
