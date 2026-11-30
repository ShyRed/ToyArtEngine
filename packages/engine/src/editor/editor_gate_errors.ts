/**
 * The two editor errors the engine raises before (or instead of) loading `@toyart/editor`
 * (M08 §20): TAE9601 and TAE9611 belong to the editor range TAE96xx, but the engine cannot import
 * the editor's catalog statically (E1, the layering test), so their templates live here. The
 * editor's own catalog (`packages/editor/src/editor_errors.ts`) does not define them again.
 *
 * Internal module.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The templates (code, title, level, text). Tests and docs read these. */
export const editorGateErrorTemplates = {
  editorRoleRequired: errorTemplate<{ method: string }>()({
    code: "TAE9601",
    title: "Editor role required",
    level: "error",
    what: (p) =>
      `${p.method} was called, but the signed-in Account has neither the editor nor the admin role.`,
    why: () =>
      'With createGame({ editor: "ship" }) a production build opens Edit Mode only for Accounts with the editor or admin role (EDT-14).',
    fix: () =>
      "Sign in with an Account that has the editor role (an admin grants it on the Game server).",
  }),
  editorNotInBuild: errorTemplate<{ method: string }>()({
    code: "TAE9611",
    title: "Editor not in this build",
    level: "error",
    what: (p) => `${p.method} was called, but this production build does not contain the editor.`,
    why: () =>
      'The policy is "ship", but the build was made without toyartVite({ editor: true }), so the editor chunk was left out (PERF-09).',
    fix: () => "Build with toyartVite({ editor: true }) in vite.config.ts, or use a dev build.",
  }),
} as const;

/** Typed factories for TAE9601 and TAE9611. */
export const editorGateErrors = defineErrors(editorGateErrorTemplates);
