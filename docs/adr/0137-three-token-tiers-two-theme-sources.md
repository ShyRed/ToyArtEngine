# 0137. Three token tiers in one vocabulary; the UI Theme and the Studio Theme are two sources

- Status: Accepted
- Date: 2026-12-10

## Context

Before M22 the engine had three looks with three sets of colours. Player-facing UI read the
`--toy-color-*` custom properties that the UI Theme writes from the Style Vector (ADR 0013, M05).
The editor had its own `--editor-*` properties with a hard-coded amber accent. The F2 Dev Tools,
the console and the F3 overlay used inline styles and literal colours. Nothing checked that a
component used a token, and only the Game palette had a contrast test.

M22 gives the engine's own tools one professional look (the Studio Theme) and restyles every
Player-facing widget. If the tools and the Game kept separate vocabularies, every shared widget
(icon buttons, tabs, fields, tooltips) would be written twice. A Game that styles a default Screen
would also have no stable names to target.

## Decision

- **One prefix, three tiers**, all CSS custom properties:
  - _Primitive_ (`--toy-p-*`): raw values. Only a theme source writes them.
  - _Semantic_ (`--toy-color-panel`, `--toy-color-text-muted`, `--toy-space-3`, `--toy-text-m`,
    `--toy-font-body`, `--toy-motion-fast`, ...): a role. Each is defined as `var()` of a primitive.
  - _Component_ (`--toy-button-bg`, `--toy-hud-plate-bg`, `--toy-tab-active-bar`, ...): a part of a
    widget. Each is defined as `var()` of a semantic token.
- **Component CSS reads component and semantic tokens only.** A scan test rejects any literal
  colour outside the few token-definition files.
- **Two sources write the primitive tier.**
  - The UI Theme writes the Game's primitives on the Overlay root from the evaluated Style Vector,
    as before, under the new `--toy-p-*` names.
  - The Studio Theme writes constant primitives for a dark and a light variant on
    `[data-toyart-studio]` (the editor root, the Tool Dock, the profiler).
  - The same semantic and component definitions are emitted for both scopes, so one widget CSS
    reads correctly under either.
- **The M05–M18 semantic names stay** with their meaning. A Game that reads or sets
  `--toy-color-primary` keeps working.
- **A contrast test** checks every listed text/background pair under both Style Presets (normal
  and high contrast), the colour vision modes and both Studio variants against WCAG 2.2 AA.
- **Animated tokens** are registered with `@property`, so transitions run on tokens instead of on
  raw properties.

## Consequences

Positive:

- Engine tools and Game UI share widgets, focus ring, spacing and motion rules.
- A Game re-themes default Screens by setting semantic tokens, with names that stay stable.
- Contrast and "no literal colour" are machine-checked for every source.

Negative:

- One more indirection: a value reaches a widget through three `var()` steps, so debugging a
  colour means reading the chain.
- The theme writer changes names, so Game CSS that read the raw written values by name through
  `getComputedStyle` of the Overlay root sees `--toy-p-*` beside the semantic names. This is listed
  on the upgrade page.

## Alternatives considered

- **Separate vocabularies for tools and Game UI.** Duplicates every shared widget and its tests.
- **Shadow DOM per tool surface.** Isolates themes but breaks the focus keeper, axe checks and test
  selectors built since M08.
- **A CSS preprocessor or design-token build step.** Adds a toolchain for what three `var()` tiers
  and a TypeScript table already express.
