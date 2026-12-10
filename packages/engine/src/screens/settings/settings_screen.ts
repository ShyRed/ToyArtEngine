/**
 * Default Screen `engine.menu.settings` (M16 contract §17.1, UI-15): a tab strip of the settings
 * tabs; every control writes `game.settings.update(patch)` on change (no Apply button).
 *
 * The Screen shows the tabs `installDefaultScreens({ settingsTabs })` chose (default all five:
 * Graphics, Audio, Controls, Accessibility, Language). The tab strip and the tab panel
 * (`role="tabpanel"`, named by its tab) are two focus groups: menuLeft/menuRight on the strip
 * switch tabs, menuDown enters the panel, and menuLeft/menuRight there step the focused control.
 * Switching tabs disposes the previous tab's controls and builds the next one's. With a single tab
 * the strip is left out.
 *
 * Since M22 (§13.3) the Screen is a side panel (`toy-settings toy-settings--side`) that leaves the
 * right 45 % of the view undimmed, so graphics changes show live, and a preview card under the
 * tabs (`settings_preview.ts`) shows a HUD counter, a dialogue line and a button in the current
 * text and colour settings. On phones the panel is full width and the card collapses into a
 * toggle (the Screens CSS).
 *
 * @module
 */

import {
  defineScreen,
  ensureScreensCss,
  type ScreenDefinition,
  tabStrip,
  type UiElement,
} from "@toyart/ui";
import type { LocalPlayerSlot } from "@toyart/input";
import {
  screenElement,
  type ScreensContext,
  screensContextOf,
  screenTitle,
} from "../screen_context.ts";
import { accessibilityTab } from "./accessibility_tab.ts";
import { audioTab } from "./audio_tab.ts";
import { controlsTab } from "./controls_tab.ts";
import { graphicsTab } from "./graphics_tab.ts";
import { languageTab } from "./language_tab.ts";
import { settingsPreview } from "./settings_preview.ts";
import type { SettingsTabBuilder, SettingsTabContent, SettingsTabHost } from "./settings_tab.ts";

/** One tab of the settings Screen. */
export type SettingsTab = "graphics" | "audio" | "controls" | "accessibility" | "language";

/** The builder of each tab. */
const TAB_BUILDERS: Readonly<Record<SettingsTab, SettingsTabBuilder>> = {
  graphics: graphicsTab,
  audio: audioTab,
  controls: controlsTab,
  accessibility: accessibilityTab,
  language: languageTab,
};

/** The String Table key of each tab's label. */
const TAB_KEYS: Readonly<Record<SettingsTab, string>> = {
  graphics: "engine.settings.tab.graphics",
  audio: "engine.settings.tab.audio",
  controls: "engine.settings.tab.controls",
  accessibility: "engine.settings.tab.accessibility",
  language: "engine.settings.tab.language",
};

/** The settings Screen: Graphics, Audio, Controls, Accessibility and Language tabs. */
export const SETTINGS_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.settings",
  doc: "The settings Screen: Graphics, Audio, Controls, Accessibility and Language tabs.",
  labelKey: "engine.menu.settings",
  mount(host) {
    const context = screensContextOf(host.world);
    const ui = host.ui;
    const tabs = context.settingsTabs;
    // The Menu Owner's Input: a Local Player 2-4 rebinding presses its own devices (M20).
    const ownerInput = host.player === 0
      ? null
      : context.host.localPlayers.player(host.player)?.input ?? null;
    const tabHost: SettingsTabHost = {
      ui,
      settings: context.host.settings,
      input: ownerInput ?? context.host.input,
      bindingsPersist: ownerInput === null,
      renderer: context.host.renderer,
      room: context.host.room,
      platform: context.host.platform,
      openTouchLayout: touchLayoutOpener(context, host.player),
    };
    const panel = screenElement(ui, "div", "toy-settings__panel");
    panel.setAttribute("role", "tabpanel");
    let selected: SettingsTab | null = null;
    let content: SettingsTabContent | null = null;
    let strip: { readonly element: UiElement; dispose(): void } | null = null;

    const show = (tab: SettingsTab) => {
      if (tab === selected) return;
      selected = tab;
      content?.dispose();
      content = TAB_BUILDERS[tab](tabHost);
      panel.replaceChildren(...content.elements);
      panel.setAttribute("data-toy-tab", tab);
      const tabElement = strip?.element.querySelector(`[data-toy-tab="${tab}"]`) ?? null;
      if (tabElement !== null) panel.setAttribute("aria-labelledby", tabElement.id);
      else panel.setAttribute("aria-label", ui.localization.t(TAB_KEYS[tab]));
    };

    ensureScreensCss(ui);
    host.element.classList.add("toy-settings", "toy-settings--side");
    host.element.append(screenTitle(ui, "engine.settings.title"));
    const preview = settingsPreview(ui);
    if (tabs.length >= 2) {
      strip = tabStrip<SettingsTab>(ui, {
        tabs: tabs.map((id) => ({ id, labelKey: TAB_KEYS[id] })),
        value: () => selected ?? tabs[0],
        onChange: show,
      });
      host.element.append(strip.element);
      host.focusGroup(strip.element, { orientation: "horizontal" });
    }
    host.element.append(preview.element, panel);
    host.focusGroup(panel);
    if (tabs.length > 0) show(tabs[0]);
    return {
      dispose() {
        content?.dispose();
        strip?.dispose();
        preview.dispose();
      },
    };
  },
});

/** The name of the touch layout Screen (M18 §12.4), installed with the default Screens. */
const TOUCH_LAYOUT_SCREEN = "engine.menu.touchLayout";

/**
 * Opens the touch layout Screen for `player` when the default Screens include one, else
 * undefined (the Controls tab then leaves out "Customise touch controls").
 */
function touchLayoutOpener(
  context: ScreensContext,
  player: LocalPlayerSlot,
): (() => void) | undefined {
  const screens = context.screens as Partial<Record<string, ScreenDefinition<void>>>;
  const screen = screens[TOUCH_LAYOUT_SCREEN];
  if (screen === undefined) return undefined;
  return () => {
    const handle = context.host.ui.screens.push(screen, undefined, { player });
    context.opened.add(handle);
    void handle.closed.then(() => context.opened.delete(handle));
  };
}
