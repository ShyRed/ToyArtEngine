# 0056. Accounts, Players and connections are separate

- Status: Accepted
- Date: 2026-11-30

## Context

M06 adds Accounts (guest and username/password sign-in, roles, per-Account settings). M09 adds
Players in Rooms over WebSocket connections, and M20 lets two to four Local Players share one
device, one screen and one client connection. If an Account, a Player and a connection were one
concept, local co-op would need several sign-ins over several sockets, a guest could not join a
friend's session as a second Player, and per-Account data (settings, Saves, ownership of content)
would be tied to a socket that comes and goes. The words also leak into the API: tokens, rate
limits, ownership and Room limits each count one of the three.

## Decision

- **Account:** a persistent identity on a Game server: guest or registered, display name, roles,
  per-Project settings, authored content. Created and authenticated over HTTP (M06). Access and
  refresh tokens name an Account (`sub`) and a Session (one sign-in), never a Player or a
  connection.
- **Player:** a participant in a running Game World (M09): one Player Character's input source,
  owner of the Entities it simulates. Every Player belongs to exactly one Account; one Account
  normally has one Player per Game World.
- **Connection:** one transport between a client and the server (a WebSocket, M09). A connection
  is opened with an Account's access token and carries one or more Players: the primary Player of
  that Account and, in local co-op (M20), up to three Local Players, each either signed in with
  its own Account or seated as a guest seat of the primary Account.
- **Counting rules:** rate limits count per IP, Account or connection as SRV-21 says; Room and
  World limits (`MaxPlayersPerRoom`, `MaxPlayersPerWorld`) count Players; ownership and Saves
  belong to Players and are persisted per Account.

## Consequences

Positive:

- Local co-op adds Players to an existing connection without new sign-in flows or sockets.
- Accounts, settings and authored content survive reconnects and device changes.
- Each limit has one obvious unit.

Negative:

- The M09 protocol needs a Player id inside messages (a small per-message field) even though most
  connections carry a single Player.
- Guest seats of a primary Account need a policy for their Saves (merge into the primary Account or
  stay session-only), decided in M20.

## Alternatives considered

- **Player = Account = connection.** Simplest for one Player per device, but local co-op would need
  one socket and one sign-in per Player.
- **Player = connection, Account optional.** Players without Accounts could not keep settings or
  Saves across devices, which A11Y-11 and M10 need.
