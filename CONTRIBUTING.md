# Contributing

Thanks for your interest in ToyArtEngine. The project is **pre-alpha**: APIs change between
milestones, and most work follows the [roadmap](docs/roadmap/README.md). Issues with bug reports,
questions and ideas are welcome. For larger changes, please open an issue first so we can agree on
the approach before you write code.

## Before you start

- [AGENTS.md](AGENTS.md) is the single source for commands, conventions and the definition of done.
  It is written for humans and AI agents alike.
- [CONTEXT.md](CONTEXT.md) defines the vocabulary; use its terms exactly in code, docs and commits.
- Features have stable IDs in [docs/features.md](docs/features.md); decisions are recorded as ADRs in
  [docs/adr/](docs/adr/README.md).

## Setup

You need [Deno](https://deno.com) 2.9.5+ and the [.NET SDK](https://dotnet.microsoft.com) 11.0.100+.
Node.js is not used.

```sh
deno task verify    # everything: TS checks + C# format check, build, tests
deno task format    # format TypeScript (deno fmt) and C# (dotnet format)
deno task dev       # sandbox at http://localhost:5173
```

## Pull requests

- Keep a pull request to one concern, with tests for every behaviour change.
- `deno task verify` must pass; CI runs the same checks on Linux and Windows.
- Update the docs that describe the changed behaviour (package `README.md`, `docs/features.md`
  status, `CONTEXT.md` for new terms, a new ADR for a decision that is costly to reverse).
- Describe the look of anything visual in the neutral terms of [docs/art-style/](docs/art-style/README.md).
  Do not name commercial games, franchises, publishers or characters as references.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
