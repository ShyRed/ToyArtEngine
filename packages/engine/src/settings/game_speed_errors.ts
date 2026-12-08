/**
 * The Game Speed message (A11Y-07; M18 contract §13.6, §18): TAE9049, logged at info level with its
 * code (catalog levels are "error" and "warn") when the setting changes while the Game is in a
 * Room. It lives apart from `engine_errors.ts` (M18 §2.3); `tools/catalog.ts` adds it to the
 * engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const gameSpeedErrorTemplates = {
  gameSpeedOfflineOnly: /* @__PURE__ */ errorTemplate<{ gameSpeed: number }>()({
    code: "TAE9049",
    title: "Game speed is offline only",
    level: "warn",
    what: (p) => `Game speed ${p.gameSpeed} is stored but not applied while the Game is in a Room.`,
    why: () =>
      "In a Room the server keeps the authority and every Player shares one clock; slowing one client would desync it (I3).",
    fix: () => "None needed; the setting applies again when the Game leaves the Room.",
  }),
} as const;

/** Typed factories for the Game Speed message. */
export const gameSpeedErrors = defineErrors(gameSpeedErrorTemplates);
