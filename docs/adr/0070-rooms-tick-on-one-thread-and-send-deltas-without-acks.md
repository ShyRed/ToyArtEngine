# 0070. Rooms tick on one thread and send delta Snapshots without acks

- Status: Accepted
- Date: 2026-12-01

## Context

The server runs Rooms at 20 Hz (ADR 0020) in one process. Connections receive on their own tasks,
Rooms change state on joins, leaves and owned updates, and every Tick each connection needs a
Snapshot that holds only what changed for it (NET-10, NET-19). Delta compression usually works
against the last Snapshot the client acknowledged, because UDP may lose any Snapshot. Our transport
is a WebSocket: ordered and reliable (ADR 0069).

## Decision

- **One Room, one logical thread.** Each Room owns a tick loop task. Receive loops decode and
  validate messages, then post commands (join, leave, owned update, disconnect, resume) to the Room's
  inbox. The Room drains the inbox at the start of each Tick, so Room state needs no locks. The Room
  manager takes a lock only to reserve a seat when a Player joins.
- **Absolute deadlines.** The loop waits for `start + n × period`, so the tick rate does not drift;
  a Tick that starts more than five periods late resets the schedule and counts as late. Tick
  duration and late Ticks are metrics.
- **Deltas against what was enqueued.** Per connection the Room remembers the state it last put in
  that connection's send queue. Because the transport delivers everything in order, the next
  Snapshot holds only differences from it; no acks exist. If the send queue is too full, the Room
  skips that connection's Snapshot for the Tick and keeps the old baseline, so the next one covers
  both Ticks. A connection that skips Snapshots for 5 s is disconnected as a slow consumer.
- **Full Snapshots** go out on join and on resume; the client removes replicated Entities that a full
  Snapshot does not contain.
- **The Entity store is plain data.** A server Entity holds its Owner, Prefab, Level, the quantized
  transform and velocity (generated protocol types) and opaque Component blobs with a change Tick
  each. The server never simulates physics (SRV-27).

## Consequences

Positive:

- Room logic is single-threaded and testable by calling `Tick()` directly with a fake clock.
- No ack bookkeeping, no resend logic, and Snapshot size tracks real change.

Negative:

- Per-connection baselines cost memory per Entity per Player (small at Room sizes).
- A change of transport to unreliable datagrams would need acks and a baseline window; the
  Snapshot builder is the one place to change.

## Alternatives considered

- **Locks around shared Room state.** More contention and harder tests for no gain at 20 Hz.
- **Acked baselines (as for UDP).** Needed only for unreliable transports.
- **Full Snapshots every Tick.** Simple, but bandwidth grows with Entities × Players × 20 Hz.
