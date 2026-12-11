/**
 * `BASE_CSS` (M05 contract §4.3, §4.4, ADR 0022): every selector is scoped to
 * `[data-toyart-overlay]`, every public class name of §4.3 has a rule, the safe-area variables and
 * gutters exist, touch targets get the 44 px floor, button labels are bold large text, the focus
 * ring is always drawn for keyboard and gamepad focus, and text wraps instead of overflowing.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { BASE_CSS } from "./base_css.ts";
import { HUD_CSS } from "../widgets/hud/hud_css.ts";
import { TOASTS_CSS } from "../widgets/toasts_css.ts";

/** Every selector of every rule (keyframe steps and at-rule preludes excluded). */
function selectors(css: string): string[] {
  const found: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{/g)) {
    const prelude = match[1].trim();
    if (prelude.startsWith("@")) continue;
    for (const selector of prelude.split(",")) {
      const trimmed = selector.trim();
      if (/^(from|to|\d+%)$/.test(trimmed)) continue;
      found.push(trimmed);
    }
  }
  return found;
}

Deno.test("every selector starts with [data-toyart-overlay] (nothing leaks into the host page)", () => {
  const all = selectors(BASE_CSS);
  assert(all.length > 50);
  for (const selector of all) assert(selector.startsWith("[data-toyart-overlay]"), selector);
});

Deno.test("every public class name and hook of §4.3 has a rule", () => {
  const names = [
    ".toy-panel",
    ".toy-button",
    ".toy-button--primary",
    ".toy-button--secondary",
    ".toy-button--danger",
    ".toy-icon-button",
    ".toy-pause-button",
    ".toy-backdrop",
    ".toy-visually-hidden",
    ".toy-heading",
    ".toy-text",
    ".toy-hud-text",
    ".toy-list",
    ".toy-screen",
    '[data-toy-state="entering"]',
    '[data-toy-state="leaving"]',
    ".toy-dialog",
    ".toy-toast",
    ".toy-toast--success",
    ".toy-toast--warning",
    ".toy-toast--danger",
    ".toy-bubble",
    ".toy-counter",
    ".toy-hearts",
    '.toy-heart[data-fill="empty"]',
    ".toy-bar",
    ".toy-timer",
    ".toy-objective",
    ".toy-minimap",
    ".toy-loading",
    ".toy-loading__bar",
    ".toy-conflict",
    ".toy-hint--keyboard",
    ".toy-hint--gamepad",
    ".toy-hint--touch",
    ".toy-stepper",
    ".toy-stepper__value",
    ".toy-stepper__previous",
    ".toy-stepper__next",
    ".toy-focus-ring",
    "[data-toy-touch-controls",
    "toy-glyph",
  ];
  // Since M22 (§2.3) toasts and hearts live in their area style sheets, mounted by the first widget.
  const all = [BASE_CSS, HUD_CSS, TOASTS_CSS].map(selectors).flat().join("\n");
  for (const name of names) assert(all.includes(name), name);
});

Deno.test("safe areas, gutters and the HUD grid of §4.4", () => {
  for (const side of ["top", "right", "bottom", "left"]) {
    assert(BASE_CSS.includes(`--toy-safe-${side}: env(safe-area-inset-${side}, 0px);`), side);
    assert(BASE_CSS.includes(`max(var(--toy-gutter), var(--toy-safe-${side}))`), side);
  }
  assert(BASE_CSS.includes("--toy-gutter: 12px;"));
  assert(BASE_CSS.includes("--toy-gutter: 8px;"));
  // The centre column is capped so a long bottom hint never squeezes the corner slots.
  assert(
    BASE_CSS.includes(
      "grid-template: auto 1fr auto / minmax(0, 1fr) fit-content(40%) minmax(0, 1fr);",
    ),
  );
  assert(BASE_CSS.includes("+ 168px)"), "the HUD keeps the touch controls' area free");
});

Deno.test("touch targets, bold large button labels, the focus ring and wrapping text", () => {
  assert(BASE_CSS.includes("min-width: max(44px, var(--toy-touch-min))"));
  assert(
    BASE_CSS.includes(
      "min-height: max(44px, var(--toy-touch-min), calc(2.75rem * var(--toy-text-scale)))",
    ),
  );
  assert(BASE_CSS.includes("--toy-touch-min: 48px;"));
  assert(
    BASE_CSS.includes("font-weight: 700;") &&
      BASE_CSS.includes("font-size: calc(max(20px, 1.25rem) * var(--toy-text-scale));"),
  );
  assert(
    BASE_CSS.includes(
      "[data-toyart-overlay] :focus-visible, [data-toyart-overlay] .toy-focus-ring:focus { outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color); outline-offset: var(--toy-focus-ring-offset); transition: none; }",
    ),
  );
  assert(BASE_CSS.includes("overflow-wrap: anywhere;") && BASE_CSS.includes("hyphens: auto;"));
  assert(
    BASE_CSS.includes(
      "--toy-text-min: calc(max(16px, 1rem) * var(--toy-text-scale) + var(--toy-text-boost));",
    ),
  );
  assert(
    BASE_CSS.includes(
      "--toy-text-min: calc(max(18px, 1.125rem) * var(--toy-text-scale) + var(--toy-text-boost));",
    ),
  );
  assertEquals(BASE_CSS.includes("innerHTML"), false);
});

Deno.test("hearts have a visible shape: a sized, masked heart in the danger colour, half filled", () => {
  const heart = HUD_CSS.match(/\[data-toyart-overlay\] \.toy-heart \{([^}]*)\}/)?.[1] ?? "";
  assert(heart.includes("width: 1.6em;") && heart.includes("height: 1.45em;"), heart);
  assert(heart.includes("var(--toy-color-danger"), heart);
  assert(heart.includes('mask: url("data:image/svg+xml,'), heart);
  assert(HUD_CSS.includes('.toy-heart[data-fill="half"] {\n  background: linear-gradient(90deg'));
  assert(HUD_CSS.includes('.toy-heart[data-fill="empty"] { opacity: 0.35; }'));
});

Deno.test("stacked modal Screens share one grid cell; dialog actions are a row; HUD-text Glyphs keep their ink", () => {
  assert(BASE_CSS.includes('[data-toy-layer="modal"] > :not(.toy-backdrop) { grid-area: 1 / 1; }'));
  assert(BASE_CSS.includes(".toy-dialog__actions { flex-direction: row;"));
  assert(
    BASE_CSS.indexOf(".toy-dialog__actions {") > BASE_CSS.indexOf(".toy-list {"),
    "after .toy-list",
  );
  assert(
    BASE_CSS.includes(
      ".toy-hud-text toy-glyph { color: var(--toy-color-text); -webkit-text-stroke: 0; }",
    ),
  );
});

Deno.test("Glyphs default to 1.5em tall, so keycap labels stay legible next to body text", () => {
  assert(BASE_CSS.includes("height: var(--toy-glyph-size, 1.5em);"));
});

Deno.test("M14 captions: subtitle sizes, plate opacity, sound cues; reduced motion drops slide and fade", () => {
  for (
    const name of [
      ".toy-subtitles {",
      ".toy-subtitles--small",
      ".toy-subtitles--large",
      ".toy-subtitles__line {",
      ".toy-subtitles__line--sound",
      ".toy-sound-cue {",
      ".toy-sound-cue__arrow",
      ".toy-sound-cue__label",
    ]
  ) {
    assert(BASE_CSS.includes(name), name);
  }
  // Sizes scale the text-scaled minimum (1.0, 1.35, 1.75 × body).
  assert(BASE_CSS.includes("calc(var(--toy-text-min) * var(--toy-subtitle-scale))"));
  assert(BASE_CSS.includes("--toy-subtitle-scale: 1.35;"));
  assert(BASE_CSS.includes("--toy-subtitle-scale: 1.75;"));
  assert(
    BASE_CSS.includes(
      "color-mix(in srgb, var(--toy-color-caption-bg) calc(var(--toy-subtitle-bg-opacity) * 100%), transparent)",
    ),
  );
  const reduced = '[data-toyart-overlay][data-toy-reduce-motion="true"]';
  assert(BASE_CSS.includes(`${reduced} .toy-subtitles__line { animation: toy-fade-in`));
  assert(BASE_CSS.includes(`${reduced} .toy-sound-cue { transition: none; }`));
});

Deno.test("a Screen without a panel leaves room for a hovered button's scale, so it never scrolls", () => {
  assert(BASE_CSS.includes(".toy-screen:not(.toy-panel) { padding: 6px; }"));
  assert(
    BASE_CSS.indexOf(".toy-screen:not(.toy-panel) {") > BASE_CSS.indexOf(".toy-screen {"),
    "after the .toy-screen rule it adds to",
  );
  assert(
    BASE_CSS.includes(
      ".toy-button:hover, [data-toyart-overlay] .toy-icon-button:hover { transform: scale(1.04); }",
    ),
  );
});
