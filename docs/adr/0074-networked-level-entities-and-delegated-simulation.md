# 0074. Networked Level Entities, Ownership Transfer and delegated simulation

- Status: Accepted
- Date: 2026-12-01

## Context

M09 replicates only Player Characters, and the Owner places its own. M10 needs boxes to pick up and
throw (NET-09), NPCs simulated by a client (NET-25), messages to whoever owns an Entity (NET-26) and
server-chosen spawns (NET-27). The server must know which Level Entities take part without
simulating them (SRV-27), and clients already load the same Level documents.

## Decision

- **The server reads Level documents.** It loads a Room's Level through the Project content (the
  document store, else the served client content) and extracts spawn points and **networked**
  Entities: entries whose own data or Prefab root has the Component `networked`. Each gets a Net Id
  bound to its Stable ID; clients bind the Level Entity with that `uid` instead of spawning a copy.
- **Owners.** An Entity's Owner is a Player or the server (0). `networked.simulation` is `delegated`
  (a client simulates it) or `server` (nobody simulates; only Rule Handlers and transfers change
  it). `networked.transferable` lets a Player request it.
- **Ownership Transfer** is decided by the Room in inbox order: the first valid request in a Tick
  wins; later ones are denied. Checks: transferable, not held by another Player, distance from the
  requester's Player Character, a short cooldown. The new Owner receives the last accepted state;
  everyone else sees the new Owner in the next Snapshot. Releasing returns the Entity to its
  default authority.
- **Delegated simulation** in Rooms goes to the connected Player with the lowest reported RTT. When
  the delegate leaves or drops, the Room reassigns at once (within one Tick) with the last state.
  With no connected Player the Entity is dormant. Assignments do not move when a faster Player
  joins.
- **Spawns.** On join the Room places the Player Character itself: the Player's saved position in
  this Game World, else a spawn point of the Level (round robin among equal names). The client
  teleports its Player Character there; the first owned update is checked like any other.
- **Owner-routed Entity messages** go client → server → Owner in Room order; a registered handler
  may refuse or consume them first.

## Consequences

Positive:

- Level authors mark Entities `networked` in data; no Game C# is needed for boxes or NPCs.
- The server stays a validator: it never runs physics or Behaviors.

Negative:

- Server and client must read the same Level revision; a Level edited during a running Room applies
  to the next Room.
- A delegate can cheat for the Entities it simulates within the sanity checks, as any Owner can
  (ADR 0008).

## Alternatives considered

- **Server-owned NPCs simulated on the server.** Contradicts SRV-27 and ADR 0008.
- **Clients announce networked Entities.** A client could invent Entities; the Level is the shared
  source of truth.
- **Rebalancing delegates continuously by RTT.** Causes visible hand-offs for little gain in Rooms.
