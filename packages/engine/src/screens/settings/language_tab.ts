/**
 * The Language tab of the settings Screen (M16 contract §17.1): one Choice Stepper over "Follow the
 * browser" (writes `locale: null`, removing the Player's choice) and every locale of the String
 * Tables (`ui.localization.locales`), each shown by its `language.<locale>` endonym with its `lang`.
 *
 * @module
 */

import { choiceStepper } from "@toyart/ui";
import type { SettingsTabBuilder, SettingsTabContent } from "./settings_tab.ts";

/** The stepper value of "Follow the browser" (no locale stored). */
const FOLLOW_BROWSER = "";

/** Builds the Language tab. */
export const languageTab: SettingsTabBuilder = ({ ui, settings }): SettingsTabContent => {
  const locales = ui.localization.locales;
  const stepper = choiceStepper<string>(ui, {
    labelKey: "engine.settings.language",
    choices: [
      { value: FOLLOW_BROWSER, key: "engine.settings.followBrowser" },
      ...locales.map((locale) => ({ value: locale, key: `language.${locale}`, lang: locale })),
    ],
    value: () => settings.value.locale ?? FOLLOW_BROWSER,
    onChange: (locale) => settings.update({ locale: locale === FOLLOW_BROWSER ? null : locale }),
  });
  return { elements: [stepper.element], dispose: () => stepper.dispose() };
};
