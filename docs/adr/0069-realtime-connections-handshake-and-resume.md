# 0069. Realtime connections: one WebSocket, a Hello handshake and resume tokens

- Status: Accepted
- Date: 2026-12-01

## Context

M09 adds the realtime connection between a client and the Game server (NET-01, NET-05, NET-15,
SEC-13). Constraints: the Access Token never appears in a URL (M06), the client may be a browser or
a headless Deno process, the server is one ASP.NET Core process behind an optional reverse proxy,
the client must survive short network drops without losing its Player, and the development tools
must simulate a bad network although WebSockets run over TCP.

## Decision

- **One endpoint, `/ws`**, on the same origin as the client and the HTTP API. Binary frames carry
  MessagePack, text frames carry the JSON debug encoding; the client picks one with the subprotocol
  `toyart-msgpack` or `toyart-json`. One message per frame; per-Tick batching happens inside the
  Snapshot and owned-update messages, which carry every Entity of the Tick.
- **Origin allowlist.** A browser upgrade whose `Origin` is not the request's own origin or listed
  in `ToyArt:Realtime:AllowedOrigins` is answered 403 before the upgrade. A request without `Origin`
  (headless clients) is allowed: the check protects Players' browsers from foreign pages, it is not
  client authentication.
- **Hello handshake.** The first message is `Hello` with the protocol version, the Access Token and
  an optional resume token, within 5 s. A version mismatch gets `Refused` with the server's version
  so the client can show the version screen. The server answers `Welcome` with the Player id, tick
  rate, heartbeat, limits and a fresh single-use **Resume Token**.
- **Resume.** When a connection drops, its Player stays in the Room for the grace window (default
  60 s), the Player Character frozen. A new connection whose Hello carries the Resume Token takes the
  Player back and gets a full Snapshot. A valid Resume Token authenticates on its own, so a client
  whose Access Token expired (or a tab-scoped guest without a refresh cookie) can still resume.
- **Reconnect.** The client retries after 1, 2, 4, 8 and 16 s, then every 30 s, and gives up resuming
  (not reconnecting) once the grace window has passed.
- **Heartbeat and clock.** The client sends `Ping` every 5 s and five times at connect; `Pong` gives
  RTT and the server clock offset (NTP style, minimum-RTT filter). Either side closes after 15 s of
  silence.
- **Network simulation** (development only) delays messages in both directions by latency and
  jitter. Loss is simulated as TCP shows it: a "lost" message is delivered late by one retransmit
  delay (200 ms) and holds back the messages behind it, never dropped, because the protocol relies on
  an ordered, reliable stream.

## Consequences

Positive:

- No token in URLs or logs; the same client code runs in a browser and in Deno.
- A tab reload or a short Wi-Fi drop keeps the Player and its Player Character.
- Loss simulation behaves like the real transport, so delta Snapshots stay valid under it.

Negative:

- Head-of-line blocking: one late packet delays everything behind it. Acceptable at 20 Hz for the
  co-op and casual games ADR 0020 targets; WebTransport datagrams are a later option.
- A stolen Resume Token can take over a Player within the grace window; it is single-use, random,
  rotated on every Welcome and never logged.

## Alternatives considered

- **Token in the query string or a cookie on the upgrade.** URLs end up in logs; cookies do not exist
  for headless clients and would add CSRF concerns to the upgrade.
- **WebTransport.** Unreliable datagrams avoid head-of-line blocking, but browser and Kestrel support
  is not yet good enough to be the only transport.
- **Dropping messages in the loss simulator.** Would break delta encoding and test a transport we do
  not have.
