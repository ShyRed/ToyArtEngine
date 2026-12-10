/**
 * The style error catalog (TAE4xxx; M01 contract §4, M03 contract §14). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const styleErrorTemplates = {
  invalidStylePreset: errorTemplate<{ id: string }>()({
    code: "TAE4001",
    title: "Invalid Style Preset",
    level: "error",
    what: (p) => `Style Preset "${p.id}" is invalid.`,
    why: () =>
      "Every field must match stylePresetFields (ranges, #RRGGBB colors), toon shading needs bands, near must be less than far, every palette needs the gameplay slots and every Style Color must resolve against the preset's palette.",
    fix: () => "Fix each problem listed below.",
  }),
  unknownPaletteSlot: errorTemplate<
    { slot: string; preset: string; candidates: readonly string[] }
  >()({
    code: "TAE4002",
    title: "Unknown palette slot",
    level: "error",
    what: (p) => `Palette slot "${p.slot}" in Style Preset "${p.preset}".`,
    why: (p) => `The active palette has no slot with this id.${hint(p.candidates)}`,
    fix: () =>
      "Use a slot id from style.preset.palette.slots, a #RRGGBB color, or add the slot with styleOverrides.",
  }),
  unknownStylePreset: errorTemplate<{ id: string; candidates: readonly string[] }>()({
    code: "TAE4003",
    title: "Unknown Style Preset",
    level: "error",
    what: (p) => `Style Preset "${p.id}".`,
    why: (p) =>
      `No shipped or registered Style Preset has this id (shipped: "diorama", "storybook").${
        hint(p.candidates)
      }`,
    fix: () =>
      'Use "diorama" or "storybook", register the preset (createGame({ stylePresets }) or style.registry.registerPreset), or pass a complete StylePreset object.',
  }),
  unsupportedStyleOverride: errorTemplate<{ palette: string }>()({
    code: "TAE4004",
    title: "Unsupported style override",
    level: "error",
    what: (p) => `A style override names the palette id "${p.palette}".`,
    why: () => "Retired in M03: string palette ids are supported since STY-09.",
    fix: () => "Nothing raises this code any more; unknown palette ids raise TAE4006.",
  }),
  invalidStyleBlend: errorTemplate<{ detail: string }>()({
    code: "TAE4005",
    title: "Invalid style blend",
    level: "error",
    what: (p) => `Preset Blend rejected: ${p.detail}.`,
    why: () => "`blend` is empty, a weight is negative or non-finite, or the weights sum to 0.",
    fix: () =>
      "Give at least one positive weight, e.g. { blend: { diorama: 0.7, storybook: 0.3 } }.",
  }),
  unknownPalette: errorTemplate<{ id: string; candidates: readonly string[] }>()({
    code: "TAE4006",
    title: "Unknown palette",
    level: "error",
    what: (p) => `Palette "${p.id}".`,
    why: (p) => `The palette id is not registered.${hint(p.candidates)}`,
    fix: () =>
      'Use a shipped id ("storybook/twilight") or registerPalette / createGame({ palettes }) first.',
  }),
  unknownStyleLayer: errorTemplate<
    { id: string; reason: "unknown" | "duplicate"; candidates: readonly string[] }
  >()({
    code: "TAE4007",
    title: "Unknown style layer",
    level: "error",
    what: (p) => `Style Layer "${p.id}".`,
    why: (p) =>
      p.reason === "duplicate"
        ? "A layer with this id is already active."
        : `The id is neither a registered layer nor a Style Preset.${hint(p.candidates)}`,
    fix: () =>
      "Register it (style.registry.registerLayer, createGame({ styleLayers })) or fix the id; give pushed layers unique ids.",
  }),
  styleZoneAnchor: errorTemplate<{ cause: "none" | "several" | "notRoot" }>()({
    code: "TAE4008",
    title: "Style Zone anchor",
    level: "warn",
    what: (p) =>
      p.cause === "none"
        ? "Style Zones exist but no Entity has styleAnchor."
        : p.cause === "several"
        ? "Several Entities have styleAnchor."
        : "The styleAnchor Entity is not a root Entity.",
    why: () => "Zone weights need exactly one root anchor position.",
    fix: () => "Add styleAnchor: {} to the Player (a root Entity); remove extra anchors.",
  }),
  invalidStyleTransition: errorTemplate<{ detail: string; candidates: readonly string[] }>()({
    code: "TAE4009",
    title: "Invalid style transition",
    level: "error",
    what: (p) => `Style transition rejected: ${p.detail}.`,
    why: (p) =>
      `durationS must be >= 0 and finite, ease a core EaseName, weights in 0..1.${
        hint(p.candidates)
      }`,
    fix: () => "Use durationS >= 0, a core EaseName and weights in 0..1.",
  }),
  unknownStyleChannel: errorTemplate<{ path: string; candidates: readonly string[] }>()({
    code: "TAE4010",
    title: "Unknown style channel",
    level: "error",
    what: (p) => `Style Vector channel "${p.path}".`,
    why: (p) => `The path is not in STYLE_LAYOUT.${hint(p.candidates)}`,
    fix: () => 'Use a schema path, e.g. "post.bloom.strength" or "post.dof.mode=stage".',
  }),
  styleLayerLimit: errorTemplate<{ count: number; limit: number }>()({
    code: "TAE4011",
    title: "Style layer limit",
    level: "warn",
    what: (p) => `${p.count} active Style Layers; only ${p.limit} are evaluated.`,
    why: () => "Bounded work per Tick; the lowest-priority layers are skipped.",
    fix: () => "Release layers you no longer need; merge zones.",
  }),
  projectionNotBlendable: errorTemplate<{ site: string; from: string; to: string }>()({
    code: "TAE4012",
    title: "Projection not blendable",
    level: "error",
    what: (p) => `${p.site} would change camera.projection from "${p.from}" to "${p.to}".`,
    why: () =>
      "camera.projection changes the camera type, which three.js keys render objects by; it cannot fade.",
    fix: () =>
      "Keep one projection across blended presets and layers; change it with style.set (or a Level style without styleTransition).",
  }),
  duplicateStyleRegistration: errorTemplate<{ kind: string; id: string }>()({
    code: "TAE4013",
    title: "Duplicate style registration",
    level: "error",
    what: (p) => `The ${p.kind} id "${p.id}" is already registered with a different value.`,
    why: () =>
      "Registered ids are stable references (Style Zones, blends, palette overrides); shipped ids can never be replaced.",
    fix: () => 'Use a new id (e.g. "myGame/night"), or register the identical value (a no-op).',
  }),
  invalidLightingMood: errorTemplate<{ preset: string; path: string; reason: string }>()({
    code: "TAE4015",
    title: "Invalid Lighting Mood",
    level: "error",
    what: (p) => `Style Preset "${p.preset}": ${p.path} ${p.reason}.`,
    why: () =>
      "A Lighting Mood overrides only lighting, sky, fog, shafts, post.grade, post.bloom and the light palette slots (MOOD_SECTIONS), and the preset's mood must name one of its moods.",
    fix: () =>
      "Move the other fields out of the Mood into the preset itself, or set mood to a key of moods.",
  }),
  unknownLightingMood: errorTemplate<
    { mood: string; site: string; candidates: readonly string[] }
  >()({
    code: "TAE4016",
    title: "Unknown Lighting Mood",
    level: "error",
    what: (p) =>
      `${p.site} names Lighting Mood "${p.mood}", which no contributing Style Preset defines.`,
    why: (p) =>
      `A mood override takes its values from the base Style Preset of the stack; it is ignored.${
        hint(p.candidates)
      }`,
    fix: () => "Use a Mood of the Level's Style Preset, or add the Mood to that preset's moods.",
  }),
  styleResolutionNotLoaded: errorTemplate<{ method: string }>()({
    code: "TAE4017",
    title: "Style resolution not loaded",
    level: "error",
    what: (p) => `${p.method} was called before the style resolution code was loaded.`,
    why: () =>
      "Style resolution lives in the lazy entry @toyart/style/resolve, which the style Plugin loads during game.start() before the first Level (M24 §5.3).",
    fix: () =>
      "Await game.start() before resolving styles, or import @toyart/style/resolve directly.",
  }),
} as const;

/** Typed factories for every style error. */
export const styleErrors = defineErrors(styleErrorTemplates);
