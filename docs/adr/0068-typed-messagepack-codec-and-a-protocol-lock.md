# 0068. A typed MessagePack codec on both sides and a protocol lock

- Status: Accepted
- Date: 2026-12-01

## Context

M09 turns the two-message protocol of M00 into the real wire protocol: Snapshots, owned updates,
Rooms and the handshake. ADR 0010 chose a schema DSL with generated TS and C# code, MessagePack on
the wire, `@msgpack/msgpack` in TS and MessagePack-CSharp in C#. Three needs appeared while writing
the M09 contract:

- **Byte-exact round trips (QA-06).** The fixtures must prove that TS and C# write the same bytes.
  `@msgpack/msgpack` writes a JS number by value: `2.0` in a `float64` field becomes the integer
  `2`, and a `float32` field is written as float64. MessagePack-CSharp writes by declared type. The
  two sides decode each other, but the bytes differ, so a fixture can only compare values.
- **Decode limits (SEC-03).** The server must refuse oversized, too-deep and out-of-range messages
  before game code. The client should refuse the same on what it receives.
- **Versioning (NET-21).** "Protocol version derived from the schema" needs a record of what was
  shipped, so a breaking edit is caught at codegen time rather than at runtime between two builds.

## Decision

- **The DSL grows** arrays (with `maxItems`), enums (append-only names, an integer on the wire),
  nested structs (a MessagePack array, like a message), optional fields (`nil` when absent), and
  limits on strings, bytes and integers. Each message declares its direction (`toServer`,
  `toClient`).
- **Codegen writes the codec, not a library.** The generated TS encoder and decoder use a small
  in-repo MessagePack writer and reader (`packages/net/src/wire/`) that write every field by its
  declared type, with the same smallest-form integer rules as MessagePack-CSharp. C# keeps
  MessagePack-CSharp with source-generated formatters (AOT safe) and a generated envelope codec.
  `@msgpack/msgpack` stays in the import map for other users but the protocol no longer imports it.
- **Limits are generated.** Both sides decode with a byte limit, a depth limit and the field limits
  of the schema; the generated validators reject unknown enum values and out-of-range integers.
- **A protocol lock.** `protocol/protocol.lock.json` records the shipped layout of every message,
  struct and enum at the current `protocolVersion`. Codegen fails (TAE8201) when the schema changes
  an existing field, struct or enum value at the same version; appending fields and messages is
  compatible. Bumping `protocolVersion` rewrites the lock. The handshake compares versions only; a
  schema hash is sent for diagnostics.
- **JSON debug mode** is a second generated codec: named fields, enum names, bytes as base64. It is
  chosen per connection by WebSocket subprotocol and allowed by the server only in Development
  unless configured.
- **Fixtures are generated.** Codegen writes one sample value per message (and per optional-field
  variant) with its MessagePack hex and its JSON form to `schemas/fixtures/protocol/`. The TS tests
  check that encoding gives the hex; the C# tests decode the hex, re-encode it to the same bytes and
  compare the JSON.

This supersedes ADR 0010 only in the TS library choice; everything else in ADR 0010 stands.

## Consequences

Positive:

- The fixtures prove identical bytes in both languages for every message.
- Limits live in the schema next to the fields they protect, and the server rejects bad input in
  the generated layer before any Room sees it.
- A breaking edit fails at `deno task codegen`, not in a mixed deployment.

Negative:

- About 400 lines of MessagePack writer and reader to own and test in TS.
- The lock file is one more generated file to commit with every schema change.

## Alternatives considered

- **Keep `@msgpack/msgpack` and compare decoded values only.** Simpler, but misses encoding drift
  (float width, integer forms) that a third client or a cache key would notice, and gives no depth
  limit.
- **A version number edited by hand with no lock.** Relies on reviewers to spot a breaking edit.
- **A version equal to the schema hash.** Every additive change would break old clients, which
  NET-21 rules out.
