/**
 * The settings Screen's preview card (UI-22, M22 contract §13.3): under the tabs a small card
 * shows a sample HUD counter, a line of dialogue and a button. It is built from the same classes
 * and Design Tokens as the real widgets, so the current text scale, readable font, high contrast
 * and colour vision mode show in it at once, as the controls change them.
 *
 * On phones (< 600 CSS px wide) the card collapses behind a toggle button
 * (`.toy-settings__preview-toggle`, shown by the Screens CSS only there); the card is decorative
 * for assistive technology (`aria-hidden` sample content), the toggle says what it shows.
 *
 * Internal module of the settings Screen.
 *
 * @module
 */

import type { UiElement, UiRuntime } from "@toyart/ui";
import { screenElement } from "../screen_context.ts";

/** A sample count shown by the preview's HUD counter. */
const SAMPLE_COUNT = 12;

/** The preview card and its teardown. */
export interface SettingsPreview {
  readonly element: UiElement;
  dispose(): void;
}

/** A `<span>` with the text of `key` (localized with the Screen). */
function textOf(ui: UiRuntime, className: string, key: string): UiElement {
  const span = screenElement(ui, "span", className);
  span.setAttribute("data-toy-text", key);
  return span;
}

/** Builds the preview card (`.toy-settings__preview`). */
export function settingsPreview(ui: UiRuntime): SettingsPreview {
  const card = screenElement(ui, "section", "toy-settings__preview");
  card.setAttribute("data-toy-collapsed", "true");
  const toggle = screenElement(ui, "button", "toy-button toy-settings__preview-toggle");
  toggle.setAttribute("type", "button");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("data-toy-text", "engine.settings.preview.show");
  const onToggle = () => {
    const open = card.getAttribute("data-toy-collapsed") === "true";
    card.setAttribute("data-toy-collapsed", open ? "false" : "true");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  };
  toggle.addEventListener("click", onToggle);

  const body = screenElement(ui, "div", "toy-settings__preview-body");
  body.setAttribute("aria-hidden", "true");
  const heading = textOf(ui, "toy-settings__preview-title", "engine.settings.preview");
  const counter = screenElement(
    ui,
    "div",
    "toy-counter toy-hud-plate toy-settings__preview-counter",
  );
  const icon = ui.document!.createElement("toy-icon");
  icon.setAttribute("name", "star");
  const value = screenElement(ui, "span", "toy-hud-text");
  value.textContent = ui.localization.formatNumber(SAMPLE_COUNT);
  counter.append(icon, value, textOf(ui, "toy-text", "engine.settings.preview.counter"));
  const line = screenElement(ui, "p", "toy-text toy-settings__preview-line");
  line.setAttribute("data-toy-text", "engine.settings.preview.line");
  const button = textOf(
    ui,
    "toy-button toy-button--primary toy-settings__preview-button",
    "engine.settings.preview.button",
  );
  body.append(heading, counter, line, button);
  card.append(toggle, body);
  return {
    element: card,
    dispose: () => toggle.removeEventListener("click", onToggle),
  };
}
