# M09 implementation notes: stream A (protocol, wire codec, quantization)

Deviations from the [M09 runtime API contract](../m09-runtime-api.md) and decisions it left open.

## Files

- Implementation note (A): besides the files of §2, stream A added private helpers inside its own
  folders: `protocol/codegen/model.ts` (the resolved schema model, DSL validation, canonical types,
  schema hash), `protocol/codegen/codegen_errors.ts` (TAE8201), `protocol/codegen/cs_shared.ts`,
  `cs_validation_codegen.ts` and `cs_json_codegen.ts` (the C# generator split along its sections,
  DEV-06), `packages/net/src/wire/wire_path.ts` (TAE8107 with field paths), `base64.ts` and
  `protocol_runtime.ts` (helpers the generated TS calls; not exported from `mod.ts`).
- Implementation note (A): `protocol/codegen/ts_codegen.ts` is one generator class of about 690
  lines (the DEV-06 "one cohesive class" exception, ~700); split it along its section dividers
  before it grows.
- Implementation note (A): per the stream A task, A edited `packages/net/mod.ts` (owned by C1 from
  now on): it exports the generated protocol, the wire API (`MessagePackWriter`,
  `MessagePackReader`, the `MessagePackType` union `peekType()` returns, `WireLimits`,
  `CLIENT_DECODE_LIMITS`, `encodeValue`, `decodeValue`), the §7.1 realtime types (skeleton in
  `src/realtime/realtime_types.ts`), `realtimeErrors`, and `export * from
  "./src/replication/exports.ts"` (currently only the quantize functions and constants).
  `netInfo.dependsOn` is unchanged: nothing of stream A imports `@toyart/world`.
- Implementation note (A): `server/tests/ToyArtEngine.Server.Tests/ToyArtEngine.Server.Tests.csproj`
  (no listed owner) now links `schemas/fixtures/protocol/messages.json` and
  `schemas/fixtures/net-quantization.json` to `TestData/`, like `chunk-keys.json`.
  `server/src/ToyArtEngine.Protocol/ToyArtEngine.Protocol.csproj` compiles `Quantization.cs`
  explicitly (`EnableDefaultCompileItems` stays false).
- Implementation note (A): `deno.json` codegen tasks are unchanged (their permissions suffice; the
  lock and fixtures are written by the same `protocol/codegen.ts`). `@msgpack/msgpack` stays in
  the import map (`@toyart/assets` binary documents use it); the protocol no longer imports it.

## Needed elsewhere (not done by A)

- Implementation note (A): the engine's error catalog list (`packages/engine/src/catalog/error_catalogs.ts`,
  stream D) and `packages/engine/src/errors_catalog_test.ts` should register
  `realtimeErrorTemplates` (TAE81xx, `packages/net/src/realtime/realtime_errors.ts`) and
  `codegenErrorTemplates` (TAE8201, `protocol/codegen/codegen_errors.ts`); `docs/errors.md`
  (stream E) needs their entries.
- Implementation note (A): the generated protocol exports an interface `ComponentName` (the
  struct of §5), and `@toyart/core` exports a type `ComponentName` (the Component type-map key).
  `@toyart/engine` re-exports net names one by one, so nothing clashes today; stream D must not
  re-export the struct under that name (alias it, e.g. `NetComponentName`, if it is needed).

## Wire codec and generated TS

- Implementation note (A): `encodeMessage` and `encodeMessageJson` validate the message first and
  throw TAE8107 with the path (`OwnedUpdate.entities[0].components[0].componentId`). Field paths
  start with the message name; array items are `[i]`.
- Implementation note (A): `encodeMessage(message, writer)` resets the supplied writer; with or
  without one it returns `writer.view()` (no copy), valid until the writer's next use.
- Implementation note (A): the envelope must be exactly `[id, fields]`; trailing bytes after it,
  an unknown id or a non-array field list are TAE8107 (C#: `ProtocolMessageException`).
- Implementation note (A): decoders check an array's item count against `maxItems` before reading
  any item, and every container's count against the remaining bytes.
- Implementation note (A): string limits count UTF-16 code units on both sides (`string.length`,
  C# `string.Length`).
- Implementation note (A): the TAE8107 parameters are `{ path, offset, reason }` (`offset` null for
  JSON); the other TAE81xx parameter shapes are in `realtime_errors.ts` (C1 may extend them).
- Implementation note (A): `encodeValue` refuses `undefined`, functions, symbols, bigints, class
  instances (anything but plain objects, arrays and `Uint8Array`) and nesting deeper than 64 (a
  cycle) with TAE8107 and the path in `details.path`; the replication layer reports TAE8109.
  `decodeValue` keeps a `__proto__` key as an own data property.
- Implementation note (A): the JSON debug form writes an absent optional as `null`; on read a
  missing field gets its default, `null` for a non-optional field is TAE8107, a missing `data` is
  `{}`, unknown fields are ignored. Bytes are standard base64 with padding. JSON depth counts the
  root object as 1, like the MessagePack envelope.
- Implementation note (A): enum value lists and name→index tables in the generated TS are module
  private; only the §3.2 names are exported.

## Generated C#

- Implementation note (A): additions to the §4.3 C# surface: `ProtocolDirection` (the return type
  of `ProtocolInfo.DirectionOf`, which throws `ArgumentOutOfRangeException` for an unknown id),
  `ProtocolInfo.NameOf(id)` (null when unknown), `ProtocolMessageException` (`Path`, `Rule`; thrown
  by `Decode`, `Read` and by `Encode`/`Write` on an invalid message), `ProtocolLimits` as a class
  `(maxBytes, maxDepth)` with `ProtocolLimits.ServerDefault` (65 536, 12), `ProtocolCodec.Options`,
  `ProtocolCodec.Encode(message) → byte[]`, `ProtocolJson.Write(message) → string`,
  `ProtocolValidation.ThrowIfInvalid`, and the internal source-generated `ProtocolResolver`
  (`CompositeResolver(ProtocolResolver, BuiltinResolver)`, no dynamic resolver).
- Implementation note (A): `ProtocolCodec.Decode` first walks the whole message once with a
  MessagePack reader and an explicit depth stack, so the depth limit also covers skipped extra
  fields (MessagePack-CSharp's own depth check only sees what its formatters read); then it
  deserializes with `UntrustedData.WithMaximumObjectGraphDepth(MaxDepth)` and the reader depth
  starting at 1 for the envelope; then validates. Extension types are refused.
- Implementation note (A): non-optional struct properties are initialized `= null!`, so a missing
  struct is rejected by validation like in TS (`Correction.transform`); server code must set every
  struct field when it builds a message. Strings, bytes and arrays default to empty, so a missing
  trailing field of those types decodes like TS. Verified: MessagePack-CSharp v3's generated
  formatters keep these initializers for missing trailing fields.
- Implementation note (A): `ProtocolValidation` also checks `int64` fields against ±2^53−1 (TS
  cannot represent more), and null strings, bytes and arrays (`"required"`).

## Fixtures, lock, quantization

- Implementation note (A): the fixture sample values rotate through 5, 200, 40 000, 3·10^9, 5·10^9,
  −7, −100, −30 000, −2·10^9, −5·10^9 (skipping those outside a field's limits), strings `"toy"`,
  `"toy-ä✓"`, `"level.tabletop"` (cut to the field's limit) and bytes of 1, 300 and 0 bytes. The
  schema has no float field; codegen's float samples (0.5, −2.25, 1024.125) are covered by a
  codegen test with a test schema.
- Implementation note (A): the lock records each message's `direction` too; changing it at the
  same version is a breaking change (TAE8201). Struct and enum names are compared by name, so a
  rename reads as "removed or renamed".
- Implementation note (A): `PROTOCOL_SCHEMA_HASH` covers the version, enums, structs and messages
  with their limits (not the doc strings).
- Implementation note (A): the C# quantization API uses doubles and tuples:
  `QuantizePosition(x, y, z, chunkSizeMeters) → NetTransform` (rotation 0),
  `DequantizePosition(transform, size) → (X, Y, Z)`, `QuantizeRotation(x, y, z, w) → uint`,
  `DequantizeRotation(packed) → (X, Y, Z, W)`, `QuantizeVelocity(x, y, z) → NetVector`,
  `DequantizeVelocity(velocity) → (X, Y, Z)`; constants `PositionUnitMeters`, `RotationBits`.
  `quantizePosition` (TS) leaves `out.rotation` untouched.
- Implementation note (A): a zero or non-finite quaternion quantizes as identity. Chunk coordinates
  are clamped to int32 like the other position fields.
- Implementation note (A): the inputs of `schemas/fixtures/net-quantization.json` are hand-chosen;
  the expected quantized integers were computed once with the TS implementation and spot-checked by
  hand (identity packs to 3 758 621 184); dequantized values compare within 1e-9 on both sides.
