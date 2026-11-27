# 0011. SQLite via Microsoft.Data.Sqlite with hand-written repositories

- Status: Accepted
- Date: 2026-11-27

## Context

The server persists Accounts, Projects/Assets metadata, Chunk Edit Layers, cached Critical Data and Player
state. It must stay a single self-contained Native AOT binary (ADR 0009) with zero external services.

## Decision

- Storage is a single **SQLite** file per server, accessed with **Microsoft.Data.Sqlite**.
- Data access lives in **thin, hand-written repository classes** (one per aggregate, for example
  `AccountRepository`, `ChunkRepository`) using parameterized SQL.
- Schema changes are **plain-SQL migration files** (`NNNN_<slug>.sql`) applied in order at startup and
  tracked in a `schema_migrations` table.
- WAL mode is enabled. Large binary blobs (imported Assets) are stored on disk next to the database,
  referenced by Asset ID.
- Critical Data cache key: `(world, chunk_x, chunk_z, generator, generator_version, seed)`.

## Consequences

Positive:

- AOT-safe with no reflection; SQL is explicit and readable for humans and agents.
- Zero-ops deployment: back up one file (plus the asset folder).

Negative:

- Mapping code is written by hand.
- SQLite's single-writer model limits write throughput; fine for single-process v1 (ADR 0020), a
  storage interface keeps a later move to another database possible.

## Alternatives considered

- **EF Core.** Productive, but limited Native AOT support and hides SQL behind conventions.
- **Dapper.AOT.** AOT-friendly and less boilerplate, but adds an interceptor-based source generator for
  modest savings; may be revisited if mapping code grows.
- **PostgreSQL or another server database.** More scalable, but an extra service to run for every Game.
- **Document files on disk (JSON per chunk).** Simple, but no transactions or queries.
