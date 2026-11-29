/**
 * The Language Choice Stepper shared by the title Screen and the pause menu: "System language",
 * "English", "Deutsch". Language names are endonyms (the engine String Tables hold `language.en` and
 * `language.de` in every locale) and carry `lang` on the visible text (fonts and hyphenation; the
 * slider's spoken value follows the Overlay's language). Picking a language persists it through
 * Local Settings; "System language" removes the choice and follows the browser again
 * (`localization.setLocale(null)`).
 *
 * @module
 */

import { choiceStepper, type HudWidget, type UiRuntime } from "@toyart/engine";

/** What the stepper offers: follow the browser, or one of the demo's two String Table locales. */
export type LanguageChoice = "system" | "en" | "de";

/** The choice the stepper shows for the current localization state. */
export function currentLanguageChoice(ui: UiRuntime): LanguageChoice {
  const localization = ui.localization;
  if (localization.followsBrowser) return "system";
  return localization.locale === "de" ? "de" : "en";
}

/** Builds the stepper; mount `element` inside a Screen's focus group container. */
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
