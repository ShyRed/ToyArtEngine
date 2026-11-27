# @toyart/net

Client side of multiplayer with distributed authority: WebSocket transport, replication, prediction and interpolation.

Status: stub. No engine features yet; the placeholder export is `netInfo`.

## Responsibilities

- WebSocket client and the generated protocol (`src/generated/protocol.g.ts`, MessagePack, JSON debug mode).
- Replication of ECS component data; clients simulate the entities they own and the server sanity-checks.
- Client-side prediction for owned entities, interpolation for remote ones (server tick 20 Hz).
- Interest management on the client: subscribe to entities in nearby chunks.

## Must NOT

- Hand-edit anything in `src/generated/`; change `protocol/schema.ts` and run `deno task codegen`.
- Contain gameplay rules or authoritative validation (that is the C# server).

## Dependencies

- `@toyart/core`
- `@toyart/world`

npm: `@msgpack/msgpack`.
