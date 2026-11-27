# 0027. Actionable errors and error-code ranges

- Status: Accepted
- Date: 2026-11-27

## Context

ToyArtEngine is used by people and AI agents who learn the engine from its errors. A bare
`Error("invalid component")` forces them to read engine source; a validation error that reports only
the first problem forces many edit-run cycles. Automation (`window.__toyart`), logs and the C# server
also need to recognize errors by something more stable than message text.

## Decision

- **One error type.** Every engine error is a `ToyArtError` with `code`, `title`, `what`, `why`, `fix`,
  `docs`, JSON-serializable `details` and `problems`. Its message always has the same shape:
  `<code> <title>: <what>` then `Why:`, `Fix:` and `Docs:` lines, plus one `- <path>: <message>` line per
  validation problem. Messages name the next action (for example the exact `definePlugin({ components:
  [...] })` call) and include did-you-mean suggestions (edit distance <= 2, at most 3).
- **Validation reports every problem at once.** Schema validation, Level loading, simulation options
  and Style Presets collect all problems into one error.
- **Codes are `TAE` plus 4 digits and stable forever.** The first digit is the owning package
  (1 core, 2 render, 3 input, 4 style, 5 animation, 6 physics, 7 world/assets, 8 net and protocol with
  80xx–84xx for the TS client and 85xx–89xx for the C# server, 9 engine), the second digit the area.
  Codes are never reused or renumbered; retired codes stay in their catalog marked retired. C#
  (`ToyArtException`) uses the same code space.
- **Catalogs, not ad hoc strings.** Each package declares its codes once with `defineErrors` and throws
  through typed factories (`throw coreErrors.unknownComponent({ name, site, candidates })`). Errors at
  level `warn` are logged with their code instead of thrown.
- **Docs per code.** `docs/errors.md` has one heading and anchor per code; a test keeps catalogs and
  docs in sync and checks that each code lies in its package's range.
- **Category loggers.** `getLogger(category)` with per-category levels (`setLogLevel`, `?log=`), pluggable
  sinks and `captureLogs()` for tests; a `ToyArtError` logs its full message with its code.

## Consequences

- Positive: errors are self-explaining for people and agents; automation can filter by code
  (`__toyart.errors()`); tests assert codes instead of message text; docs links never rot silently.
- Negative: every new error needs a catalog entry, a docs heading and a code from the right range;
  the catalog test enforces this, which adds a little friction.

## Alternatives considered

- **Plain `Error` subclasses per failure.** Typed, but no stable cross-language identity and no common
  message shape.
- **Message-text matching in tests and tools.** Breaks whenever wording improves.
- **Global sequential codes.** Simpler numbering, but ownership is invisible and packages would race
  for numbers.
