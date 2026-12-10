/**
 * The Studio Theme (M22 contract §6.1, §6.2): both variants carry every primitive the Game's UI
 * Theme writes, the neutral greys stay under OKLCH chroma 0.01, the accent is amber, every rule is
 * scoped under `[data-toyart-studio]`, the Studio fonts are declared, and the shared `tae-*`
 * classes streams build on exist.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { hexToOklab } from "@toyart/style";
import { STUDIO_THEME, studioThemeCss } from "./studio_theme.ts";
import { contrastRatio } from "./theme_colors.ts";
import { UI_THEME_VARIABLES } from "./theme_variables.ts";

/** Every selector of every rule (at-rule preludes and keyframe steps excluded). */
function selectors(css: string): string[] {
  const found: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{/g)) {
    const prelude = match[1].trim();
    if (prelude.startsWith("@")) continue;
    found.push(...prelude.split(",").map((selector) => selector.trim()));
  }
  return found;
}

Deno.test("each variant holds every colour primitive the Game's UI Theme writes", () => {
  for (const variant of ["dark", "light"] as const) {
    const palette = STUDIO_THEME[variant] as Readonly<Record<string, string>>;
    for (const name of UI_THEME_VARIABLES) {
      if (/font|radius|border-width|depth$|shadow|letter|text-boost/.test(name)) continue;
      assert(palette[name] !== undefined, `${variant} ${name}`);
    }
  }
});

Deno.test("panel, raised, sunken and border are neutral greys (OKLCH chroma <= 0.01)", () => {
  for (const variant of ["dark", "light"] as const) {
    const palette = STUDIO_THEME[variant] as Readonly<Record<string, string>>;
    for (const key of ["panel", "surface-raised", "surface-sunken", "border"]) {
      const [, a, b] = hexToOklab(palette[`--toy-p-${key}`]);
      assert(Math.hypot(a, b) <= 0.01, `${variant} ${key}`);
    }
  }
});

Deno.test("the accent is amber #FFB020 in dark and a darker amber at 3:1 on the light panel", () => {
  const dark = STUDIO_THEME.dark as Readonly<Record<string, string>>;
  const light = STUDIO_THEME.light as Readonly<Record<string, string>>;
  assertEquals(dark["--toy-p-accent"], "#FFB020");
  assertEquals(dark["--toy-p-focus"], dark["--toy-p-accent"]);
  assert(contrastRatio(light["--toy-p-accent"], light["--toy-p-panel"]) >= 3);
  assertEquals(light["--toy-p-focus"], light["--toy-p-accent"]);
});

Deno.test("every rule is scoped under [data-toyart-studio]; both variants and the fonts are declared", () => {
  const css = studioThemeCss();
  for (const selector of selectors(css)) assertStringIncludes(selector, "[data-toyart-studio]");
  assertStringIncludes(css, '[data-toyart-studio][data-toyart-studio="dark"] {');
  assertStringIncludes(css, '[data-toyart-studio][data-toyart-studio="light"] {');
  assertStringIncludes(css, '@font-face { font-family: "Inter";');
  assertStringIncludes(css, '@font-face { font-family: "JetBrains Mono";');
  assertStringIncludes(css, '@font-face { font-family: "Inter Fallback"; src: local("Arial")');
  assertStringIncludes(css, "--toy-text-scale: 1;");
});

Deno.test("the shared Studio classes exist", () => {
  const css = studioThemeCss();
  for (
    const name of [
      ".tae-panel",
      ".tae-icon-button",
      ".tae-icon-button--small",
      ".tae-button--primary",
      ".tae-toolbar",
      ".tae-tooltip",
      ".tae-kbd",
      ".tae-tabs",
      '.tae-tab[aria-selected="true"]',
      ".tae-field--mixed",
      '.tae-row[aria-selected="true"]',
      ".tae-section__header",
      ".tae-muted",
      ".tae-mono",
    ]
  ) {
    assertStringIncludes(css, name);
  }
  assertStringIncludes(css, '[data-toy-input="gamepad"] [data-toyart-studio] :focus');
});
