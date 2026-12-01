# 0010. Schema-first wire protocol with MessagePack encoding

- Status: Accepted (TS codec superseded by 0068)
- Date: 2026-11-27

## Context

The TS client and C# server exchange many message types (Snapshots, owned-entity updates, Game Actions,
Critical Data). Hand-writing matching types in two languages drifts. The encoding must be compact
(20 Hz Snapshots, Chunk data) and AOT-safe in C#.

## Decision

- Define every message once in a small TS DSL in **`protocol/schema.ts`**.
- **`protocol/codegen.ts`** (run with `deno task codegen`) emits:
  - `packages/net/src/generated/protocol.g.ts`
  - `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs`
- Generated files are committed. CI regenerates and fails if they differ.
- Encoding is **MessagePack**: `@msgpack/msgpack` in TS, **MessagePack-CSharp** in source-generated,
  AOT-safe mode in C#. Messages use integer keys for compactness.
- A **JSON debug mode** (toggled in dev tools) sends the same messages as JSON for inspection.

## Consequences

Positive:

- One source of truth; type errors appear on both sides when the schema changes.
- Compact binary frames, fast to encode and decode, AOT-compatible.

Negative:

- We maintain a small DSL and code generator.
- Binary frames are unreadable in browser dev tools without the JSON debug mode.
- Schema evolution rules (append-only keys, no reuse) must be followed by hand.

## Alternatives considered

- **JSON everywhere.** Readable, but 2–4x larger and slower for Snapshots and Chunk data.
- **Protocol Buffers / FlatBuffers.** Mature codegen, but extra toolchains (protoc/flatc), heavier
  generated code and less readable schemas for our size.
- **Hand-written types on both sides.** Drift is guaranteed.
- **C# as the schema source.** Would require running .NET during TS-only work; the TS DSL runs with Deno.
