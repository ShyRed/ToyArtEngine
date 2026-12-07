# 0122. Soak bots are protocol-level clients; CI runs a 2-minute soak

- Status: Accepted
- Date: 2026-12-07

## Context

QA-07 asks for 64 headless bots connected to a Game World with simulated latency and loss,
checking memory, tick time and desync; PERF-04 sets the server limits (tick ≤ 10 ms of 50 ms at 64
Players, ≤ 16 KB/s downstream per client). Every CI job must finish within 10 minutes. A full
headless Game per bot (physics, streaming colliders) would need several CPU cores for 64 bots.

## Decision

- **Bots speak the protocol, not the engine.** A Soak Bot is `@toyart/net`'s realtime client in
  Deno: guest sign-in, quick join into the Open World Room, a placed Player Character, Chunk
  requests for the `low` Streaming Rings, owned updates along a seeded walk at the client send
  rate, and NET-20 network simulation on its own sends and receives. 64 bots share one process.
- **The server is measured through its Admin API** (M17): Room tick and tick-phase profile,
  process memory. Bots measure their own downstream bytes and compare what they receive about
  each other with what each other sent (desync).
- **Where it runs:** pull-request CI runs 64 bots for 2 minutes (job `soak-smoke`), and the
  `memory-*` e2e shards run a 2-minute browser memory session on desktop and mobile emulation.
  Every job stays within the 10-minute rule.
- Soak configuration raises rate limits through configuration, never through code exemptions.

## Consequences

Positive:

- 64 bots fit one CI runner; the server sees the same messages real clients send.
- A regression in tick time or bandwidth shows up in every pull request within 2 minutes.

Negative:

- Bots do not run client gameplay code, so a client-side desync bug in physics or prediction is
  not covered (the e2e suites and the browser session cover the client).
- Slow leaks that only show after much longer than 2 minutes are not covered by CI.

## Alternatives considered

- **64 headless engine Games.** Realistic but needs many cores; not CI-sized.
- **A 30-minute soak (nightly or in CI).** Would catch slower leaks, but a CI job breaks the
  10-minute rule for every pull request and a nightly workflow reports only after the merge. Not
  adopted for now.
- **A server-side load generator.** Skips the transport and the handshake.
