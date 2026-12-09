# M19 1.0 Release Candidate

**Status:** planned · **Depends on:** [M16](m16-gameplay-kit-and-starters.md), [M17](m17-distribution-and-operations.md), [M18](m18-performance-mobile-accessibility.md), [M23](m23-performance-hardening.md) · **Features:** 2 · [Roadmap](README.md)

## Goal

Release ToyArtEngine 1.0: every Must feature done, documentation complete for humans and AI agents,
a release candidate soaked in real use, and the 1.0.0 packages published.

## Why now

It is the last milestone by definition. Its feature scope is small on purpose; the work is closing gaps,
fixing bugs found by the starters and the soak, and making the docs match the shipped behaviour.

## Scope

| Area         | Feature IDs | Notes                                                                                                                                                 |
| ------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| API docs     | DEV-04      | `deno doc` output for every package and XML docs for every public C# type, each with an example                                                       |
| Task recipes | DEV-25      | `docs/how-to/`: add a Component, a Behavior, a Game Action with Rule Handler, a Cosmetic or Critical Generator, a data table, a Level, a Style Preset |

Also in this milestone (no new feature IDs): the 1.0 release checklist, security review of SEC-01 to SEC-18,
triage of every open Should feature.

## Deliverables

- Generated API reference published with the docs; `docs/how-to/` recipes.
- `docs/roadmap/` updated: all milestones `done`, slipped Should features listed for v1.x.
- Release notes for 1.0.0 and an upgrade page from the last preview.

## Exit criteria

- Every Must feature in `docs/features.md` is done; every Should feature is done or explicitly moved to v1.x
  with a note in this file.
- `deno doc --lint` reports no missing docs for exported symbols; C# builds with missing-XML-doc warnings as errors.
- Each how-to recipe is executed end to end once on a fresh `dotnet new toyart-game` by an AI agent with no
  other context, and the result passes the single verify command (DEV-23).
- Security review of SEC-01 to SEC-18 completed and recorded; dependency scans show no known high-severity issues.
- `1.0.0-rc.1` is published; the three starters run on a public test server for at least 2 weeks with no
  open P0/P1 bugs; then `1.0.0` is tagged from the same commit plus fixes only.

## Demo

A Game Developer (or agent) goes from `dotnet new toyart-topdown` to a deployed, multiplayer, editable
game following only the published docs.

## Dependencies

M16 (starters), M17 (release pipeline), M18 (budgets set), M23 (the budgets met without raised caps on the
polished showcase starters and demo the release candidate is soaked with; M22 and M21 through it).

## Risks / open questions

- Scope pressure: new features found during the RC go to v1.x unless they block a Must.
- Define P0/P1 bug severity in `AGENTS.md` before the RC starts.

## Related ADRs

All accepted ADRs in [docs/adr/](../adr/README.md); any ADR superseded during development must be marked.
