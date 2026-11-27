# ToyArtEngine.Protocol

C# message types for the ToyArtEngine client/server wire protocol.

- Source of truth: `protocol/schema.ts` (small TS DSL) at the repo root.
- `deno task codegen` (see `protocol/codegen.ts`) writes `Generated/Protocol.g.cs` here and
  `packages/net/src/generated/protocol.g.ts` for the TS client. Both outputs are committed.
- Never edit files in `Generated/` by hand; change the schema and rerun the codegen.
- Encoding is MessagePack. The project uses MessagePack-CSharp v3 with its source generator, so
  formatters are generated at compile time and the assembly is Native AOT compatible
  (`IsAotCompatible=true`). Serialize with the generated resolver, never the dynamic one.
- The csproj compiles only `Generated/**/*.cs`; hand-written helpers would need an explicit
  `<Compile Include>`.
