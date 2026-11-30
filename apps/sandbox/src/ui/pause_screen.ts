/**
 * The sandbox pause Screen (M05 contract §16.6, §18.3, exit criteria 2, 5 and 7): opened by
 * `ui.screens.openOn("pause", pauseScreen)` with Escape or gamepad Start (and the touch pause
 * button), it holds Ticks while open and pushes the `menu` Binding Context, which releases every
 * held gameplay Action.
 *
 * Content: the heading "Paused", one vertical focus group (Resume, Controls, a Language Choice
 * Stepper, a UI Theme Choice Stepper, Account, Restart Level) and a Glyph hint row. No native
 * `select` (Choice Steppers instead, I12). Controls loads the Preact Controls Screen on demand
 * (`import("./rebinding_screen.tsx")`), so Preact is not part of the eager bundle; Account loads
 * the Account Screen the same way (`import("./account_screen.ts")`, M06 §14.3).
 *
 * Built with `host.ui.document`, so the same Screen runs on the fake document of headless tests.
 * The Choice Steppers are built through `host.ui`, so they are disposed with the Screen.
 *
 * @module
 */

import {
  choiceStepper,
  defineScreen,
  type HudWidget,
  type ScreenHost,
  type UiDocument,
  type UiElement,
  type UiRuntime,
} from "@toyart/engine";
import { sandboxLevelSource } from "../levels/levels_by_name.ts";

/** Values of the Language Choice Stepper: "system" follows the browser (`setLocale(null)`). */
export type LanguageChoice = "system" | "en" | "de";
/** Values of the UI Theme Choice Stepper (the `settings.theme` values). */
export type ThemeChoice = "style" | "diorama" | "storybook";

/** A `<button type="button">` labelled by a String Table key. */
export function menuButton(
  document: UiDocument,
  key: string,
  kind: "primary" | "secondary",
  onClick: () => void,
): UiElement {
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.setAttribute("class", `toy-button toy-button--${kind}`);
  button.setAttribute("data-toy-text", key);
  button.addEventListener("click", onClick);
  return button;
}

/** The document the sandbox UI creates elements in; throws when the Game has none. */
export function uiDocument(ui: UiRuntime): UiDocument {
  if (ui.document === null) {
    throw new Error(
      "The sandbox UI needs a document: headless tests pass createGame({ ui: { document } }).",
    );
  }
  return ui.document;
}

/** The Language choice for the current localization state (any other locale shows English). */
export function currentLanguageChoice(ui: UiRuntime): LanguageChoice {
  const localization = ui.localization;
  if (localization.followsBrowser) return "system";
  return localization.locale === "de" ? "de" : "en";
}

/** The UI Theme choice for a stored `settings.theme` (a Style Preset other than the two shows "style"). */
export function themeChoice(theme: string): ThemeChoice {
  return theme === "diorama" || theme === "storybook" ? theme : "style";
}

/** `<li>` around `child`. */
export function listItem(document: UiDocument, child: UiElement): UiElement {
  const item = document.createElement("li");
  item.append(child);
  return item;
}

/** The Language Choice Stepper: System, then the endonyms English and Deutsch. */
export function languageStepper(ui: UiRuntime): HudWidget {
  return choiceStepper<LanguageChoice>(ui, {
    labelKey: "menu.language",
    choices: [
      { value: "system", key: "language.system" },
      { value: "en", key: "language.en", lang: "en" },
      { value: "de", key: "language.de", lang: "de" },
    ],
    value: () => currentLanguageChoice(ui),
    onChange: (choice) => ui.localization.setLocale(choice === "system" ? null : choice),
  });
}

/** The UI Theme Choice Stepper: follow the Style Vector, or pin Diorama or Storybook. */
export function themeStepper(host: ScreenHost<void>): HudWidget {
  const settings = host.world.resource("settings");
  return choiceStepper<ThemeChoice>(host.ui, {
    labelKey: "menu.theme",
    choices: [
      { value: "style", key: "theme.style" },
      { value: "diorama", key: "theme.diorama" },
      { value: "storybook", key: "theme.storybook" },
    ],
    value: () => themeChoice(settings.value.theme),
    onChange: (theme) => settings.update({ theme }),
  });
}

/** One hint line: "<menuConfirm Glyph> Select  <menuBack Glyph> Back" for one device kind. */
function hintRow(document: UiDocument, device: "keyboardMouse" | "gamepad"): UiElement {
  const row = document.createElement("p");
  row.setAttribute(
    "class",
    `toy-text toy-hint--${device === "keyboardMouse" ? "keyboard" : "gamepad"}`,
  );
  for (const [action, key] of [["menuConfirm", "hint.select"], ["menuBack", "hint.back"]]) {
    const glyph = document.createElement("toy-glyph");
    glyph.setAttribute("action", action);
    glyph.setAttribute("device", device);
    glyph.setAttribute("label", "control"); // the word next to it names the Action
    const text = document.createElement("span");
    text.setAttribute("data-toy-text", key);
    row.append(glyph, " ", text, " ");
  }
  return row;
}

/** Closes the pause Screen and requests the current Level again. */
function restartLevel(host: ScreenHost<void>): void {
  const level = host.world.resource("level");
  const name = level.currentId ?? level.current;
  const source = name === null ? undefined : sandboxLevelSource(name);
  host.close();
  if (source !== undefined) level.request(source);
}

/** Loads the Preact Controls Screen (its own chunk) and pushes it over the pause Screen. */
async function openControls(host: ScreenHost<void>): Promise<void> {
  const { controlsScreen } = await import("./rebinding_screen.tsx");
  if (host.ui.screens.top === "pause") host.ui.screens.push(controlsScreen);
}

/** Loads the Account Screen (M06 §14.3) and pushes it over the pause Screen with the Game's net client. */
async function openAccount(host: ScreenHost<void>): Promise<void> {
  const { accountNet, accountScreen } = await import("./account_screen.ts");
  if (host.ui.screens.top === "pause") {
    host.ui.screens.push(accountScreen, { net: accountNet(host.world) });
  }
}

/** The pause Screen (`openOn("pause", pauseScreen)`): holds Ticks while open. */
export const pauseScreen = defineScreen({
  name: "pause",
  doc: "Pause menu: resume, controls, language, UI Theme and restart.",
  holdTicks: true,
  mount(host) {
    const document = uiDocument(host.ui);
    const title = document.createElement("h1");
    title.setAttribute("class", "toy-heading");
    title.setAttribute("data-toy-text", "menu.paused");
    title.setAttribute("data-toy-screen-title", "");
    const language = languageStepper(host.ui);
    const theme = themeStepper(host);
    const list = document.createElement("ul");
    list.setAttribute("class", "toy-list");
    list.setAttribute("role", "list");
    list.append(
      listItem(document, menuButton(document, "menu.resume", "primary", () => host.close())),
      listItem(
        document,
        menuButton(document, "menu.controls", "secondary", () => void openControls(host)),
      ),
      listItem(document, language.element),
      listItem(document, theme.element),
      listItem(
        document,
        menuButton(document, "sandbox.account.title", "secondary", () => void openAccount(host)),
      ),
      listItem(
        document,
        menuButton(document, "menu.restart", "secondary", () => restartLevel(host)),
      ),
    );
    host.element.append(
      title,
      list,
      hintRow(document, "keyboardMouse"),
      hintRow(document, "gamepad"),
    );
    host.focusGroup(list);
  },
});
