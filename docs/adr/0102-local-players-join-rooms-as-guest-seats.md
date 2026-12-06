# 0102. Local Players join Rooms as guest seats of one connection; guest seats keep no Save

- Status: Accepted
- Date: 2026-12-06

## Context

ADR 0056 separated Accounts, Players and connections so that several Local Players can share one
connection (NET-31), and left open how their Saves work. The M09 server keys Room seats by
Account id, so one Account holds one seat; Room limits must count Players; only `OwnedUpdate`
carries a Player id among the client's messages. A second sign-in per Local Player would need
account UI on a shared screen, which M20 does not have.

## Decision

- **Guest seats.** A connection's primary Player (from `Welcome`) may add up to three Local
  Players to its Room with `AddLocalPlayer`; the server creates a guest-seat Player of the primary
  Account with its own Player id and Player Character record, answered by `LocalPlayerAdded` or
  `LocalPlayerRefused` (`full`, `notInRoom`). `RemoveLocalPlayer` removes one; leaving the Room,
  a Level change, or the connection expiring removes all of them. Guest seats resume with their
  connection (`Welcome.localPlayers`).
- **Seat keys and counting.** Room seats are keyed by `accountId` for a primary and
  `accountId#<seat>` for a guest; `MaxPlayersPerRoom` and `MaxPlayersPerWorld` count every Player.
  In single-player mode the one connection may bring four Players.
- **A Player id on every message that acts for a Player.** `RequestOwnership`,
  `ReleaseOwnership`, `GameAction` and `EntityMessage` gain an appended `playerId` (0 = primary);
  a Player id that is not one of the connection's Players is malformed. Protocol version 5.
- **Guest seats keep no Save.** A guest seat has no Player Save and a session-only inventory;
  `SaveNow` for it writes nothing. Its edits to the Game World persist through the Edit Layer as
  anyone's do.

## Consequences

Positive:

- Local co-op online needs no extra sockets, sign-ins or tokens; ownership, delegation, Interest
  Management and Rule Handlers treat guest seats as ordinary Players.
- Each limit keeps one unit (Players), as ADR 0056 requires.

Negative:

- Progress of Players 2–4 is not saved across sessions in M20; a Game that needs it keeps it in the
  primary Player's Save through its own Rule Handlers until signed-in seats arrive.
- Remote clients see guest seats as ordinary Players with derived display names.

## Alternatives considered

- **One connection per Local Player.** Several sockets and guest Accounts per device, which ADR
  0056 rejected.
- **Merging guest progress into the primary Account's Save.** Needs a merge policy per Game and
  breaks when the primary plays alone later; deferred until per-seat sign-in exists.
