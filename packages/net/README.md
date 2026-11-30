# @toyart/net

The client of the Game server. Since M06: Accounts (guest, register, login, upgrade, logout,
session restore through the refresh cookie), authenticated HTTP to the server's API and the
Account's copy of the `settings` Data Document. Later (M09): WebSocket transport, replication,
prediction and interpolation. Binding contract:
[docs/architecture/m06-runtime-api.md §13](../../docs/architecture/m06-runtime-api.md#13-the-client-toyartnet-and-engine-wiring-a11y-11-core-18-mirror).

Status: M06. Game code reaches the client through `game.net` (`@toyart/engine` creates it);
`createNetClient` is exported for tools and tests.

## API

```ts
import { createNetClient } from "@toyart/net";

const net = createNetClient({ serverUrl: "http://localhost:5080" }); // default: the page origin
await net.auth.restore(); // the Account of the refresh cookie, or null
const account = net.auth.account ?? await net.auth.guest();
await net.auth.upgrade({ username: "toymaker", password: "a long password" }); // keeps the id
const me = await net.http.request<{ id: string }>("GET", "/api/account");
await net.accountSettings.put(settingsText); // the canonical settings document
await net.auth.logout();
```

- **`createNetClient({ serverUrl?, fetch? })`**: `serverUrl` must be an absolute http(s) URL; it
  defaults to `location.origin` and is TAE8006 where there is none (Deno, workers). Nothing is sent
  until a method is called.
- **`auth`**: `account`, `version` (bumps on every sign-in, sign-out and Account change),
  `restore()` (null when the cookie names no session; never throws for that), `guest()`,
  `register()`, `login()`, `upgrade()` (a signed-in guest only), `logout()` (resolves offline too)
  and `onChange(listener)`.
- **`http.request(method, path, { json, body, headers, signal, keepalive })`**: adds
  `Authorization: Bearer <access token>` when signed in, refreshes proactively when the token
  expires within 60 s, and on a 401 TAE8606 refreshes once and retries once. Concurrent requests
  share one in-flight refresh. Answers resolve to `{ status, body, headers }` (`body` is the parsed
  JSON or null).
- **`accountSettings.get()` / `put(text, { keepalive })`**: the Account's settings document for
  this server's Project (null when none); TAE8003 when signed out.
- **`dispose()`** drops the listeners; the session stays on the server.

## Errors

| Code    | When                                                                                                                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| TAE8001 | The server could not be reached, or the answer was not from a ToyArtEngine server (HTML, a 404 without a problem body). |
| TAE8002 | The server answered with a problem; `details` carry `status`, `code` (the server's TAE85xx–88xx code) and `title`.      |
| TAE8003 | A call that needs a session while signed out.                                                                           |
| TAE8004 | The Account's settings document could not be used (logged by `@toyart/engine`; local settings stay).                    |
| TAE8005 | A refresh was rejected (expired, revoked or reused token); the client signed out locally (warning).                     |
| TAE8006 | `serverUrl` is not an absolute http(s) URL, or there is no page origin.                                                 |

## Security rules (invariant S2)

- The access token lives only in the closure of `createNetClient`: never in Web Storage, a cookie
  the client writes, or a URL. It travels only in the `Authorization` header.
- The refresh token is an httpOnly `SameSite=Strict` cookie (`Path=/api/auth`) the server sets;
  scripts never see it. `refresh` and `logout` send `X-ToyArt-Csrf: 1`.
- Requests use `credentials: "same-origin"` when `serverUrl` is the page origin and `"include"`
  otherwise. The refresh cookie is `SameSite=Strict`, so a server on **another origin** cannot
  restore sessions in M06: serve the client from the Game server (one origin, S7).
- `no_token_in_url_test.ts` runs a full auth round trip against the fake server and searches every
  URL, body, header and Web Storage entry for the issued tokens, and scans the sources for storage
  APIs.

## Testing

`src/testing/fake_server.ts` is an in-memory fake of the §9.7 routes (guest, register, login,
refresh with rotation and reuse detection, logout, upgrade, the Account and its settings) with
problem bodies. `createFakeServer().fetch` is one browser; `browser()` gives another cookie jar;
`intercept` answers first (outages, delays, HTML from another origin).

## Responsibilities (M09 onward)

- WebSocket client and the generated protocol (`src/generated/protocol.g.ts`, MessagePack, JSON
  debug mode).
- Replication of ECS component data; clients simulate the entities they own and the server
  sanity-checks.
- Client-side prediction for owned entities, interpolation for remote ones (server tick 20 Hz).
- Interest management on the client: subscribe to entities in nearby chunks.

## Must NOT

- Hand-edit anything in `src/generated/`; change `protocol/schema.ts` and run `deno task codegen`.
- Contain gameplay rules or authoritative validation (that is the C# server).
- Store or log tokens, or put them in URLs (S2).

## Dependencies

- `@toyart/core` only (layering test).

npm: `@msgpack/msgpack` (generated protocol).
