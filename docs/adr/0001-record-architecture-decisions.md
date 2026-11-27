# 0001. Record architecture decisions as ADRs

- Status: Accepted
- Date: 2026-11-27

## Context

ToyArtEngine is built by humans and AI agents working in parallel. Many early choices (toolchain,
ECS shape, authority model, procedural split) look surprising without their history, and agents in
particular will "fix" deliberate choices if the reasoning is not written down next to the code.

## Decision

- Record each significant, hard-to-reverse decision as a short markdown file in `docs/adr/`, named
  `NNNN-<kebab-slug>.md` with sequential four-digit numbers.
- Each ADR has: title, Status (`Proposed | Accepted | Deprecated | Superseded by NNNN`), Date, Context,
  Decision, Consequences (positive and negative) and Alternatives considered.
- ADRs are immutable once Accepted. To change a decision, write a new ADR and mark the old one
  `Superseded by NNNN`.
- Write an ADR only when the decision is hard to reverse, surprising without context, and the result of
  a real trade-off.
- Related planning docs: the glossary is [CONTEXT.md](../../CONTEXT.md), the roadmap is
  `docs/roadmap/`, agent instructions are in `AGENTS.md` (`CLAUDE.md` contains only `@AGENTS.md`).

## Consequences

Positive:

- New contributors and agents can learn why things are the way they are in minutes.
- Re-litigating settled questions is cheap to shut down: link the ADR.

Negative:

- Small writing overhead per decision; ADRs can drift if code changes without a superseding ADR.

## Alternatives considered

- **Decisions only in PR descriptions / issues.** Hard to find, not versioned with the code.
- **One big design document.** Becomes long, gets edited in place, loses the history of why.
- **No written decisions.** Unacceptable for agent-driven development.
