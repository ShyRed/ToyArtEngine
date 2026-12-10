/**
 * The bundled font families per role and their CSS stacks (UI-20, M22 contract §4.2). Each stack
 * names the web font, then its metric-matched `"<Family> Fallback"` face (§4.3), then system
 * fonts, so text keeps its size while the file loads or when it fails.
 *
 * @module
 */

import type { FontRole } from "./font_types.ts";

/** The CSS family name of each font role (Nunito, Atkinson Hyperlegible Next, Inter, JetBrains Mono). */
export const FONT_FAMILIES: Readonly<Record<FontRole, string>> = {
  display: "Nunito",
  body: "Nunito",
  readable: "Atkinson Hyperlegible Next",
  ui: "Inter",
  mono: "JetBrains Mono",
};

/** The roles of the Player fonts (`PLAYER_FONT_FILES`); `ui` and `mono` are Studio roles. */
export const PLAYER_FONT_ROLES: readonly FontRole[] = ["display", "body", "readable"];

/** The CSS font stack of a role (§4.2). */
export function fontStack(role: FontRole): string {
  const family = FONT_FAMILIES[role];
  const tail = role === "mono" ? "ui-monospace, monospace" : "system-ui, sans-serif";
  return `"${family}", "${family} Fallback", ${tail}`;
}
