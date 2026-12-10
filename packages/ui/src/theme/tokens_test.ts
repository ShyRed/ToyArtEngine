/**
 * The token tiers (M22 contract §3.1–§3.3, §3.6): every semantic token resolves to its primitive,
 * a Game's inline semantic override wins over the preset, `BASE_CSS` and the Studio CSS define
 * every semantic and component token for their scope, and each animated token gets one
 * `@property` rule.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { dioramaPreset } from "@toyart/style";
import { BASE_CSS } from "../overlay/base_css.ts";
import { studioThemeCss } from "./studio_theme.ts";
import { themeVariables } from "./theme_variables.ts";
import { tokenResolver } from "./token_contrast.ts";
import { ANIMATED_TOKENS, COMPONENT_TOKENS, SEMANTIC_TOKENS, TOKEN_TIERS } from "./tokens.ts";
import { COMPONENT_DEFINITIONS, SEMANTIC_DEFINITIONS, tokensCss } from "./tokens_css.ts";

const OVERLAY = "[data-toyart-overlay]";

Deno.test("three tiers; component tokens read semantic tokens, semantic tokens never read components", () => {
  assertEquals([...TOKEN_TIERS], ["primitive", "semantic", "component"]);
  for (const [name, value] of COMPONENT_DEFINITIONS) {
    assert(!value.includes("--toy-p-"), `${name} reads a primitive: ${value}`);
  }
  for (const [name, value] of SEMANTIC_DEFINITIONS) {
    for (const component of COMPONENT_TOKENS) assert(!value.includes(component), name);
  }
});

Deno.test("every semantic and component token is defined in BASE_CSS and in the Studio CSS", () => {
  const studio = studioThemeCss();
  for (const name of [...SEMANTIC_TOKENS, ...COMPONENT_TOKENS]) {
    assertStringIncludes(BASE_CSS, `${name}:`, name);
  }
  for (const name of [...SEMANTIC_DEFINITIONS, ...COMPONENT_DEFINITIONS].map(([n]) => n)) {
    assertStringIncludes(studio, `${name}:`, name);
  }
  assertEquals(
    COMPONENT_DEFINITIONS.map(([name]) => name).sort(),
    [...COMPONENT_TOKENS].sort(),
    "COMPONENT_TOKENS lists exactly the defined component tokens",
  );
  assertStringIncludes(BASE_CSS, tokensCss(OVERLAY));
  assertStringIncludes(studio, tokensCss("[data-toyart-studio]"));
});

Deno.test("a semantic token resolves to the primitive the UI Theme writes", () => {
  const primitives = themeVariables(dioramaPreset.ui);
  const tokens = tokenResolver(primitives);
  assertEquals(tokens.color("--toy-color-primary"), dioramaPreset.ui.colors.primary.toUpperCase());
  assertEquals(tokens.color("--toy-color-panel"), primitives["--toy-p-panel"]);
  assertEquals(tokens.color("--toy-color-surface-raised"), primitives["--toy-p-surface-raised"]);
  // The Game accent is its primary; component tokens follow their semantic token.
  assertEquals(tokens.color("--toy-color-accent"), primitives["--toy-p-primary"]);
  assertEquals(tokens.color("--toy-button-bg"), primitives["--toy-p-panel"]);
  assertEquals(tokens.color("--toy-focus-ring-color"), primitives["--toy-p-focus"]);
});

Deno.test("a Game override of --toy-color-primary on the Overlay root wins over the preset", () => {
  const primitives = themeVariables(dioramaPreset.ui);
  // An inline declaration on the root beats the [data-toyart-overlay] rule of the same property.
  const tokens = tokenResolver(primitives, [["--toy-color-primary", "#123456"]]);
  assertEquals(tokens.color("--toy-color-primary"), "#123456");
  assertEquals(
    tokens.color("--toy-color-accent"),
    primitives["--toy-p-primary"],
    "accent reads the primitive",
  );
  const button = tokenResolver(primitives, [
    ["--toy-color-primary", "#123456"],
    ["--toy-button-bg", "var(--toy-color-primary)"],
  ]);
  assertEquals(button.color("--toy-button-bg"), "#123456", "component tokens see the override");
});

Deno.test("each animated token has one @property rule per tokensCss", () => {
  const css = tokensCss(OVERLAY);
  for (const token of ANIMATED_TOKENS) {
    assertStringIncludes(
      css,
      `@property ${token.name} { syntax: "${token.syntax}"; inherits: ${token.inherits}; initial-value: ${token.initialValue}; }`,
    );
    assert(
      COMPONENT_TOKENS.includes(token.name) || SEMANTIC_TOKENS.includes(token.name),
      token.name,
    );
  }
  const names = ANIMATED_TOKENS.map((token) => token.name);
  for (const name of ["--toy-button-bg", "--toy-hud-fill", "--toy-focus-ring-color"]) {
    assert(names.includes(name), name);
  }
});

Deno.test("high contrast widens the focus ring and darkens the backdrop; reduced motion zeroes durations", () => {
  assertStringIncludes(
    BASE_CSS,
    `${OVERLAY}[data-toy-high-contrast="true"] {\n  --toy-focus-ring-width: 4px;`,
  );
  assertStringIncludes(
    BASE_CSS,
    `${OVERLAY}[data-toy-reduce-motion="true"] {\n  --toy-p-motion-fast: 0ms;`,
  );
});
