# 0006. Code-first authoring with JSON data assets

- Status: Accepted
- Date: 2026-11-27

## Context

Game Developers (humans and agents) want to write gameplay in an editor they already use, while level
design and procedural tuning benefit from a visual in-game editor. Both must end up in versionable files.

## Decision

- A Game's client is a Vite app whose entry point calls `createGame({...})` from `@toyart/engine`.
- **Levels, Prefabs and Recipes are JSON Assets** written by the in-game editor and readable/writable by
  hand or by agents. Each has a `version` field for migrations.
- **Behaviors** (custom Components and Systems) are TS code registered by name, for example
  `registerComponent("patrol", schema)` / `registerSystem("patrol", fn)`. Data files refer to them by name.
- Unknown names in a data file produce a clear load error naming the file and the missing Behavior.

## Consequences

Positive:

- Gameplay stays in normal TS with type checking, diffs and code review.
- Data files are diffable and easy for agents to generate.
- The editor never edits code, which keeps it simple.

Negative:

- Renaming a registered Behavior requires a data migration.
- JSON is verbose for large Levels; very large data (heightfields) is stored as binary Critical Data,
  not in Level JSON.

## Alternatives considered

- **Editor-first with generated code / visual scripting.** Hard to diff and review; poor fit for agents.
- **Pure code (levels as TS modules).** No round-trip from the visual editor.
- **YAML or a custom format.** JSON needs no parser dependency and every tool understands it.
