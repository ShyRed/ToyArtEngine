# 0072. Game protocols travel as tagged payloads in engine messages

- Status: Accepted
- Date: 2026-12-01

## Context

M10 lets each Game define its own Game Actions, events, Owner-routed Entity messages, data tables
and server-visible Components in its own `protocol/schema.ts` (NET-24, AST-17). The engine's
realtime connection, codec, limits and protocol lock (ADR 0068, ADR 0069) already exist and must
keep working for every Game. The engine's C# server cannot reference a Game's types, a Game's
schema changes far more often than the engine's, and Native AOT rules out reflection-based
serializers (the M09 CI found MessagePack's dynamic resolvers in the DevHost).

## Decision

- **Tags.** Engine tags are 1–9999, Game tags are 10000–2,147,483,647. One tag space per protocol
  covers messages, Game Actions, events and Entity messages, so a tag names one thing.
- **Envelopes.** A Game never adds top-level messages. Game traffic travels in a few engine
  messages (`GameAction`, `GameActionResult`, `GameEvent`, `EntityMessage`,
  `EntityMessageDelivery`) as `(tag, payload bytes)`. The engine decodes the envelope with its
  limits first (SEC-03); the payload is decoded by the Game's generated codec, with the same rules
  and limits.
- **One DSL, shipped to Games.** The DSL and the Game codegen move into the package
  `@toyart/protocol`, which the `ToyArtEngine.Client` package ships like every engine package. A
  Game runs `deno task codegen`, which writes TS into `client/src/generated/` and C# into
  `Server/Generated/`, and keeps its own protocol lock.
- **Explicit C# formatters for Games.** Game codegen writes read and write methods on
  `MessagePackWriter`/`MessagePackReader` and `Utf8JsonReader` directly (no source generator, no
  reflection), so a Game needs no extra package or analyzer and stays AOT-clean.
- **Built-in Game Actions** of the engine (inventory, save, Level change) are declared in the
  engine schema with engine tags and use the same envelopes.

## Consequences

Positive:

- The engine protocol and its lock stay closed; Games evolve without touching them.
- One Game codec serves the browser, headless Deno clients and the C# server, byte-exact.
- A Game Server builds AOT without warnings from its generated code.

Negative:

- A payload costs a second MessagePack header and a length prefix (a few bytes).
- Two codegen paths exist in C# (source-generated engine types, explicit Game formatters) until
  the engine moves to explicit formatters too.

## Alternatives considered

- **Game messages as top-level messages with ids ≥ 10000.** The engine's receive loop and codec
  would need a pluggable message table, and the JSON debug codec a Game half.
- **MessagePack source generator in each Game.** Needs a `MessagePack` reference with analyzers in
  every Game project and a matching version.
