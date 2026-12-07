/**
 * The decal error catalog (M16 contract §16, §22): TAE2017, raised by the lazy decal renderer only,
 * so its text loads with it (§2.3); `tools/catalog.ts` adds it to the engine catalog. Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const decalErrorTemplates = {
  decalTextureUnavailable: errorTemplate<{ texture: string; reason: string }>()({
    code: "TAE2017",
    title: "Decal texture unavailable",
    level: "warn",
    what: (p) =>
      `The decal texture ${p.texture} could not be loaded (${p.reason}); its decals are not drawn.`,
    why: () =>
      "A decal draws its texture Asset; without it there is nothing to project. Logged once per Asset.",
    fix: () =>
      "Check the Asset ID (a texture.* in the Asset Manifest) and that deno task assets:import ran.",
  }),
} as const;

/** Typed factories for every decal error. */
export const decalErrors = defineErrors(decalErrorTemplates);
