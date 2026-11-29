# 0055. Error codes for `@toyart/ui`

- Status: Accepted
- Date: 2026-11-29
- Supersedes: for the ranges TAE94xx–TAE97xx only, ADR 0027's rule that the first digit of a code
  names the owning package (`@toyart/engine` keeps TAE9000–TAE9399).

## Context

ADR 0027 gives every package one first digit of the `TAE` code space, and every digit already
belongs to a package; digit 9 is `@toyart/engine`. M05 turns the `@toyart/ui` stub into a real
package with its own error catalog (Overlay, Bound Values, Screens, widgets, localization, Glyphs,
the UI Theme), and the M08 editor will need codes too. Codes are never reused or renumbered, so
the ui package cannot take a digit from another package. ADR 0038 set the precedent of carving a
sub-range out of a digit (TAE79xx for procgen out of world's 7).

## Decision

- **`@toyart/ui` owns TAE9400–TAE9599**: TAE94xx for the core, the Overlay, Screens and anchors,
  TAE95xx for localization, Glyphs and the theme. Its catalog is `uiErrors`.
- **TAE9600–TAE9799 are reserved for the editor** (M08).
- **`@toyart/engine` keeps TAE9000–TAE9399** (M05 adds settings and console codes TAE9013–TAE9020
  there). `errors_catalog_test.ts` checks ui codes against `^TAE9[45]\d\d$` and engine codes against
  `^TAE9[0-3]\d\d$`; `docs/errors.md` lists both ranges and every code.

## Consequences

Positive:

- ui gets a stable, recognizable range without renumbering any existing code.
- The engine catalog test still enforces ownership by range.

Negative:

- The first digit alone no longer names the owner for 9xxx (as for 7xxx since ADR 0038); readers
  check the range table in `docs/errors.md`.
- Digit 9 now holds two packages and a reserved range (engine, ui, editor), so each has fewer free
  codes than a whole digit would give.

## Alternatives considered

- **Renumbering to give ui its own first digit.** Codes are stable forever (ADR 0027).
- **ui codes inside the engine catalog.** Hides ownership and makes ui depend on engine, which the
  layering forbids (`engine → ui`).
- **A five-digit code space.** Breaks every existing parser, test and docs anchor for one package.
