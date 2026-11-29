/**
 * The ui error catalog: TAE94xx (core, Overlay, Screens, widgets) and TAE95xx (localization,
 * Glyphs, theme), carved out of the engine digit (ADR 0055; M05 contract §17). Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const uiErrorTemplates = {
  uiSelectorFailed: errorTemplate<{ label: string; reason: string }>()({
    code: "TAE9401",
    title: "UI selector failed",
    level: "warn",
    what: (p) => `The selector of Bound "${p.label}" ${p.reason}.`,
    why: () =>
      "Selectors run once per Frame in ui.flush and must be pure reads of the World; the last value stays and the flush continues.",
    fix: () => "Make the selector a pure read: no throws on missing data, no spawns, no writes.",
  }),
  invalidScreenName: errorTemplate<{ name: string }>()({
    code: "TAE9402",
    title: "Invalid Screen name",
    level: "error",
    what: (p) => `Screen name "${p.name}".`,
    why: () => 'Screen names are camelCase with at most one dotted prefix ("pause", "demo.title").',
    fix: () => "Rename the Screen.",
  }),
  uiNeedsDocument: errorTemplate<{ site: string }>()({
    code: "TAE9403",
    title: "UI needs a document",
    level: "error",
    what: (p) => `${p.site} needs a document to create elements, and this Game has none.`,
    why: () =>
      "Headless Games have no DOM. Screens stay queued without one; widget factories and mountPreact cannot.",
    fix: () => "Pass createGame({ ui: { document } }) in headless tests, or skip UI headless.",
  }),
  unknownOverlaySlot: errorTemplate<{ slot: string; slots: readonly string[] }>()({
    code: "TAE9404",
    title: "Unknown Overlay Slot",
    level: "error",
    what: (p) => `ui.mount("${p.slot}", ...).`,
    why: (p) => `It is not an Overlay Slot. Slots: ${p.slots.join(", ")}.`,
    fix: () => "Mount into one of the eleven Overlay Slots.",
  }),
  invalidUiArguments: errorTemplate<{ site: string }>()({
    code: "TAE9405",
    title: "Invalid UI arguments",
    level: "error",
    what: (p) => `${p.site} got inconsistent options.`,
    why: () =>
      "Options exclude each other (text and key, entity and position), or a count or duration is out of range.",
    fix: () => "Fix every problem listed below.",
  }),
  screenMountFailed: errorTemplate<{ screen: string; message: string }>()({
    code: "TAE9406",
    title: "Screen mount failed",
    level: "error",
    what: (p) => `The mount of Screen "${p.screen}" threw: ${p.message}`,
    why: () => "The Screen was removed again and its Binding Context and Tick Hold were released.",
    fix: () => "Fix the error in the Screen's mount (the cause is attached).",
  }),
  emptyFocusGroup: errorTemplate<{ screen: string }>()({
    code: "TAE9407",
    title: "Empty focus group",
    level: "warn",
    what: (p) => `A focus group of Screen "${p.screen}" has no focusable items.`,
    why: () => "Gamepad and keyboard navigation cannot reach anything in it.",
    fix: () => "Add buttons (or other focusable items) or fix the group's selector.",
  }),
  screenChangeInsideTick: errorTemplate<{ operation: string; phase: string }>()({
    code: "TAE9408",
    title: "Screen change inside Tick",
    level: "error",
    what: (p) => `${p.operation} ran in phase ${p.phase}.`,
    why: () =>
      "Screens change Binding Contexts and Tick Holds, which must not change in the middle of a Tick.",
    fix: () =>
      "Set a Resource flag and open the Screen from a frame-phase System, or use ui.screens.openOn.",
  }),
  missingUiProvider: errorTemplate<{ hook: string }>()({
    code: "TAE9409",
    title: "Missing UI provider",
    level: "error",
    what: (p) => `${p.hook} ran in a component outside UiProvider.`,
    why: () => "Preact hooks find the UiRuntime through the nearest UiProvider.",
    fix: () =>
      "Render through mountPreact (it wraps the tree) or wrap it in <UiProvider ui={...}>.",
  }),
  invalidMessage: errorTemplate<{ offset: number; expected: string }>()({
    code: "TAE9501",
    title: "Invalid message",
    level: "error",
    what: (p) => `The message does not parse at offset ${p.offset}: expected ${p.expected}.`,
    why: () =>
      "Messages use the ICU subset of the M05 contract §10.2 (plural and select need `other`; `offset:` is not supported).",
    fix: () => "Fix the message syntax (balanced braces, a known argument type, an `other` case).",
  }),
  missingString: errorTemplate<{ key: string; locale: string }>()({
    code: "TAE9502",
    title: "Missing string",
    level: "warn",
    what: (p) => `No String Table of the "${p.locale}" chain has the key "${p.key}".`,
    why: () => "The key is shown instead of text.",
    fix: () => "Add the key to the String Tables (or fix its spelling).",
  }),
  unknownLocale: errorTemplate<{ locale: string; resolved: string }>()({
    code: "TAE9503",
    title: "Unknown locale",
    level: "warn",
    what: (p) => `setLocale("${p.locale}"), but no String Table of it is loaded.`,
    why: (p) => `The locale resolved to the fallback "${p.resolved}".`,
    fix: () => "Add a String Table for the locale, or offer only localization.locales.",
  }),
  stringTableMismatch: errorTemplate<{ count: number }>()({
    code: "TAE9504",
    title: "String Table mismatch",
    level: "error",
    what: (p) => `${p.count} message(s) use other arguments than the default locale's.`,
    why: () => "Every locale's message must take the same argument names and kinds.",
    fix: () => "Align the messages listed below with the default locale.",
  }),
  missingMessageArgument: errorTemplate<{ key: string; argument: string }>()({
    code: "TAE9505",
    title: "Missing message argument",
    level: "warn",
    what: (p) => `Message "${p.key}" needs {${p.argument}}, but the call passed none.`,
    why: () => "The argument is rendered as its placeholder.",
    fix: () => "Pass the argument.",
  }),
  unboundGlyph: errorTemplate<{ target: string; device: string }>()({
    code: "TAE9506",
    title: "Unbound Glyph",
    level: "warn",
    what: (p) => `<toy-glyph action="${p.target}"> on the ${p.device} device has no Binding.`,
    why: () => 'A "?" keycap is shown (on touch the Glyph hides silently).',
    fix: () => "Bind the target for that device or hide the hint.",
  }),
  glyphOutsideOverlay: errorTemplate<{ element: string }>()({
    code: "TAE9507",
    title: "Glyph outside Overlay",
    level: "warn",
    what: (p) => `A <toy-glyph> (${p.element}) is not inside a Game's Overlay.`,
    why: () => "It cannot know the Game's Bindings or Active Device.",
    fix: () => "Mount it through ui.mount or a Screen.",
  }),
  invalidStaticArguments: errorTemplate<{ key: string }>()({
    code: "TAE9508",
    title: "Invalid static arguments",
    level: "warn",
    what: (p) => `data-toy-args of the element showing "${p.key}" is not a JSON object.`,
    why: () =>
      "Static arguments are a JSON object of strings and numbers; the message renders without them.",
    fix: () => "Fix the attribute's JSON.",
  }),
} as const;

/** Typed factories for every ui error. */
export const uiErrors = defineErrors(uiErrorTemplates);
