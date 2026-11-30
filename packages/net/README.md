# @toyart/net

The client of the Game server. Since M06: Accounts (guest, register, login, upgrade, logout,
session restore through the refresh cookie), authenticated HTTP with problem parsing, and the
Account's copy of the `settings` document. WebSocket transport, replication, prediction and
interpolation arrive with M09. Contract: [m06-runtime-api.md §13](../../docs/architecture/m06-runtime-api.md).

Game code reaches the client through `game.net` (a `NetClient`, or `null` when disabled); the
engine restores the session and mirrors the settings document before the first Frame
(`createGame({ account })`). Tools and tests create one directly:

```ts
import { createNetClient } from "@toyart/engine";

const net = createNetClient({ serverUrl: "http://localhost:5080" });
const restored = await net.auth.restore(); // null when there is no session cookie
const account = restored ?? await net.auth.guest();
await net.auth.upgrade({ username: "toy-maker", password: "wind-up-key-42" }); // same id, same data
const { body } = await net.http.request<{ assets: unknown[] }>(
  "GET",
  "/api/projects/sandbox/assets",
);
await net.auth.logout();
net.dispose();
```

## API

| Export                                   | Purpose                                                                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `createNetClient(options?)`              | Creates a `NetClient`. `serverUrl` defaults to the page origin; `fetch` can be injected for tests.          |
| `NetClient`                              | `serverUrl`, `auth`, `http`, `accountSettings`; `dispose()` stops timers and listeners (does not sign out). |
| `NetAuth`                                | `account`, `version`, `restore`, `guest`, `register`, `login`, `upgrade`, `logout`, `onChange`.             |
| `NetHttp.request(method, path, options)` | Sends a request with the access token; one refresh and retry on 401 TAE8606; proactive refresh.             |
| `AccountSettingsApi`                     | `get()` the Account's settings text (null when none), `put(text, { keepalive })`.                           |
| `AccountInfo`                            | An Account as the server describes it: id, display name, username (null for guests), roles, times.          |
| `NetResponse<T>`                         | `status`, parsed JSON `body` (null for an empty answer), `headers`.                                         |
| `netErrors`                              | The error catalog TAE8001–TAE8006.                                                                          |
| `netInfo`                                | Package info.                                                                                               |
| generated protocol                       | Message types plus `encodeMessage`/`decodeMessage` (`src/generated/protocol.g.ts`).                         |

`@toyart/engine` re-exports the types, `createNetClient` and `AccountOptions`.

## Rules

- The access token lives only in the closure of `createNetClient`: never in storage, never in a
  URL. The refresh token lives only in the httpOnly `toyart_refresh` cookie the server sets.
- `refresh` and `logout` send `credentials: "same-origin"` and the header `X-ToyArt-Csrf: 1`.
  Cookies need the client and the server on one origin (the server serves both); a `serverUrl` on
  another origin is not supported for sessions in M06.
- Concurrent requests share one in-flight refresh. A refresh rejected with TAE8608 signs out
  locally and logs TAE8005 (warn).
- `restore()` never throws for "no session" (it resolves `null`); `logout()` resolves even when the
  server is unreachable.

## Errors

| Code    | Name                    | Level | Meaning                                                                        |
| ------- | ----------------------- | ----- | ------------------------------------------------------------------------------ |
| TAE8001 | serverUnavailable       | warn  | The server could not be reached or is not a ToyArtEngine server.               |
| TAE8002 | requestFailed           | error | The server answered with a problem (status, code, title, problems in details). |
| TAE8003 | notSignedIn             | error | The call needs a session; sign in first.                                       |
| TAE8004 | accountSettingsRejected | warn  | The Account's settings could not be used; local settings kept.                 |
| TAE8005 | sessionEnded            | warn  | The session could not be refreshed; signed out locally.                        |
| TAE8006 | invalidServerUrl        | error | `serverUrl` is not an absolute http(s) URL, or there is no page origin.        |

## Testing

`src/testing/fake_server.ts` is an in-memory fake of the auth, account and settings routes
(guest, register, login, refresh with rotation, logout, upgrade, settings), including problem
bodies; pass its `fetch` to `createNetClient`, or to a headless Game through
`createGame({ headless: true, serverUrl, account: { enabled: true }, net: { fetch } })`.

## Must NOT

- Import anything but `@toyart/core`.
- Hand-edit anything in `src/generated/`; change `protocol/schema.ts` and run `deno task codegen`.
- Contain gameplay rules or authoritative validation (that is the C# server).

## Dependencies

- `@toyart/core`

npm: `@msgpack/msgpack` (generated protocol).
