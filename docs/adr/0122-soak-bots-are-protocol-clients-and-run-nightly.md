# 0122. Soak bots are protocol-level clients; the 30-minute soak runs nightly

- Status: Accepted
- Date: 2026-12-07
- Amends: the 10-minute rule for CI jobs, for the nightly workflow only

## Context

QA-07 asks for 64 headless bots connected to a Game World for 30 minutes with simulated latency
and loss, checking memory, tick time and desync; PERF-04 sets the server limits (tick ≤ 10 ms of
50 ms at 64 Players, ≤ 16 KB/s downstream per client). Every CI job must finish within 10
minutes. A full headless Game per bot (physics, streaming colliders) would need several CPU cores
for 64 bots.

## Decision

- **Bots speak the protocol, not the engine.** A Soak Bot is `@toyart/net`'s realtime client in
  Deno: guest sign-in, quick join into the Open World Room, a placed Player Character, Chunk
  requests for the `low` Streaming Rings, owned updates along a seeded walk at the client send
  rate, and NET-20 network simulation on its own sends and receives. 64 bots share one process.
- **The server is measured through its Admin API** (M17): Room tick and tick-phase profile,
  process memory. Bots measure their own downstream bytes and compare what they receive about
  each other with what each other sent (desync).
- **Where it runs:** pull-request CI runs 64 bots for 2 minutes (job `soak-smoke`); a nightly
  workflow runs the 30-minute soak and a 30-minute browser memory session with
  `timeout-minutes: 45`. That workflow is the only exception to the 10-minute job rule; `ci.yml`
  keeps it. The first 30-minute run happens on the reference machine before the milestone merges.
- Soak configuration raises rate limits through configuration, never through code exemptions.

## Consequences

Positive:

- 64 bots fit one CI runner; the server sees the same messages real clients send.
- A regression in tick time or bandwidth shows up in every pull request within 2 minutes; slow
  leaks show up overnight.

Negative:

- Bots do not run client gameplay code, so a client-side desync bug in physics or prediction is
  not covered (the e2e suites and the browser session cover the client).
- The nightly workflow reports after the merge, not before it.

## Alternatives considered

- **64 headless engine Games.** Realistic but needs many cores; not CI-sized.
- **A 30-minute job in `ci.yml`.** Breaks the 10-minute rule for every pull request.
- **A server-side load generator.** Skips the transport and the handshake.
