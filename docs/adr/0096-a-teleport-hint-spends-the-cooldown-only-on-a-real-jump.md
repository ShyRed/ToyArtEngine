# 0096. A teleport hint spends the cooldown only on a jump beyond the speed allowance

- Status: Accepted
- Date: 2026-12-05

## Context

The server checks every owned update (M09 contract §9.8, ADR 0071). Step 5 accepted an update
with the `teleport` hint whenever `ClientTeleports = Allow` and the 1 s `TeleportCooldown` had
passed, however short the move, and every such update started the cooldown again
(`LastTeleportTimeMs`). The hint was meant for long jumps: `net.send` sets it when the Entity moved
more than 5 m since the last update (§10.6).

Since PR #25 the first update after every Welcome carries the hint too, because the client cannot
know which pose the server holds after a dropped connection (M13 contract, implementation note on
the large-coords fix). A resume therefore spent the cooldown even when the Player had barely
moved, and a real teleport within the next second (an editor World Map jump, an
`openWorld.teleport` after a resync) was corrected back (TAE8907), leaving the Player Character
where no Open World Chunk was built.

## Decision

- A move within the speed allowance (`d ≤ MaxSpeed·dt·Tolerance + Slack`, with the step origin and
  `dt` of §9.8) is accepted as plain movement, flagged or not. It does not start the cooldown and
  does not start a new step origin.
- Only a flagged move beyond the allowance is a client teleport: accepted when `ClientTeleports =
  Allow` and the cooldown passed, which starts the cooldown and a new step origin at the target.
- A flagged move beyond the allowance inside the cooldown, or with `ClientTeleports = Deny`, is
  judged like any update: Correction `teleport` beyond `TeleportDistance`, else `speed`.

`SanityChecks.Check` tests the speed allowance first, then the hint. The checks reject nothing
they accepted before; they only start the cooldown less often.

## Consequences

Positive:

- A resume (or any short flagged move) no longer blocks a real teleport for a second.
- The cooldown counts only jumps the speed check would have refused, which is what it limits.

Negative:

- The step order differs from the M09 contract text (the speed allowance comes before the hint);
  the contract carries a note.
- `AcceptTeleport` (and its debug log) is now rarer; a flagged update within the allowance logs
  nothing.

## Alternatives considered

- **Keep the rule, stop hinting after a Welcome.** Brings back the lost hint PR #25 fixed: a
  teleport whose updates were lost with the dropped connection would be corrected back.
- **Use `TeleportDistance` (10 m) as the threshold instead of the speed allowance.** A flagged
  move between the allowance and 10 m would still spend the cooldown, and a move of 6 m in 50 ms
  would need the hint to pass; the speed allowance is the one bound the check already enforces.
- **A separate "resume" flag on the wire.** A protocol change (append-only field, codegen, both
  sides) for a case the distance already tells apart.
