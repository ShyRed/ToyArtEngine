# ToyArtEngine.Protocol

C# side of the ToyArtEngine realtime wire protocol (M09 contract §3–§6, ADR 0068).

- Source of truth: `protocol/schema.ts` (the DSL in `protocol/dsl.ts`) at the repo root.
- `deno task codegen` (see `protocol/codegen.ts`) writes `Generated/Protocol.g.cs` here,
  `packages/net/src/generated/protocol.g.ts` for the TS client, `protocol/protocol.lock.json`
  and the QA-06 fixtures `schemas/fixtures/protocol/messages.json`. All are committed;
  `deno task codegen:check` fails when one is stale. A breaking schema change at the same
  `protocolVersion` fails with TAE8201.
- Never edit files in `Generated/` by hand; change the schema and rerun the codegen.
- Generated API:
  - `[MessagePackObject]` classes per struct and message; every message implements
    `IProtocolMessage { int MessageId }`; enums are `int` enums with PascalCase members.
  - `ProtocolCodec.Encode(message, IBufferWriter<byte>)` / `Decode(ReadOnlyMemory<byte>,
    ProtocolLimits)`: the `[id, [fields…]]` envelope. Decoding checks the byte limit, walks the
    whole message once for the depth limit (skipped extra fields included), uses
    `MessagePackSecurity.UntrustedData` and validates the schema's limits; every failure is a
    `ProtocolMessageException` with the field path (`Snapshot.spawns[0].transform.x`).
  - `ProtocolJson.Write` / `Read`: the JSON debug form (`Utf8JsonWriter` / `JsonDocument`, no
    reflection).
  - `ProtocolValidation.Validate(message)`: null, or `<path>: <rule>`.
  - `ProtocolInfo.Version`, `SchemaHash`, `DirectionOf(id)`, `NameOf(id)`;
    `ProtocolLimits.ServerDefault` (65 536 bytes, depth 12).
- Fewer fields than the schema decode with defaults, more are skipped (appended fields stay
  compatible both ways); a missing non-optional struct is rejected.
- Encoding is MessagePack-CSharp v3 with its source generator (`ProtocolResolver`), so the
  formatters exist at compile time and the assembly is Native AOT compatible
  (`IsAotCompatible=true`). The codec never uses the dynamic resolvers.
- `Quantization.cs` (hand-written): positions as Chunk Key + millimetres, smallest-three rotations,
  velocities in mm/s, bit-identical to `packages/net/src/replication/quantize.ts`
  (shared vectors `schemas/fixtures/net-quantization.json`).
