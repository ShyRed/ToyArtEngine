# 0008. Distributed Authority for multiplayer

- Status: Accepted
- Date: 2026-11-27

## Context

Gameplay feel (movement, jumping, physics interactions) lives in TS on the client. A fully
server-authoritative simulation would need the same gameplay code in C# (or a JS runtime on the server)
and makes responsiveness depend on latency. A pure relay gives no protection for persistent worlds.

## Decision

- The **C# server** owns world state, entity ownership, persistence and validation. It always has final
  **Authority**.
- Each replicated Entity has exactly one **Owner**: a client (its own player, objects it holds) or the
  server (NPCs, world objects). The Owner simulates the Entity and sends updates.
- The server **sanity-checks** owned updates (speed limits, teleport distance, bounds, rate limits) and
  can reject, correct or revoke ownership.
- **Ownership Transfer** is always performed by the server (for example on pickup or when a player
  leaves).
- Rules that need to be cheat-resistant (inventory, crafting, trades, quest progress) are **Game Actions**
  executed by server-side **Rule Handlers** (ADR 0021).
- Owners use **Prediction**; non-owned Entities use **Interpolation** between Snapshots (ADR 0020).

## Consequences

Positive:

- Gameplay code stays in TS only; owned movement feels instant.
- Persistent state and economy rules are protected on the server.

Negative:

- A modified client can cheat within the sanity-check limits for the entities it owns (for example
  slightly faster movement). Acceptable for cooperative and casual games.
- Conflicts between owners (two players pushing the same box) need explicit ownership rules.
- A fully authoritative mode, if ever needed, is a significant later project.

## Alternatives considered

- **Relay / host-client (one client authoritative).** Simple, but host advantage, host migration and no
  persistence protection.
- **Fully server-authoritative simulation.** Best anti-cheat, but duplicates gameplay code in C# or needs a
  JS runtime on the server, and increases perceived latency.
- **Peer-to-peer lockstep.** Poor fit for browsers, many players and late joiners.
