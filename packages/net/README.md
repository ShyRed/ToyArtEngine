# @toyart/net

The client of the Game server. Since M06: Accounts (guest, register, login, upgrade, logout,
session restore through the refresh cookie), authenticated HTTP to the server's API with problem
parsing, and the Account's copy of the `settings` Data Document. Later (M09): WebSocket transport,
replication, prediction and interpolation. Binding contract:
[docs/architecture/m06-runtime-api.md §13](../../docs/architecture/m06-runtime-api.md#13-the-client-toyartnet-and-engine-wiring-a11y-11-core-18-mirror).

Status: M06. Game code reaches the client through `game.net` (a `NetClient`, or `null` when
disabled); the engine restores the session and mirrors the settings document before the first
Frame (`createGame({ account })`). `createNetClient` is exported (also from `@toyart/engine`) for
tools and tests.

## Example

```ts
import { createNetClient } from "@toyart/net";

const net = createNetClient({ serverUrl: "http://localhost:5080" }); // default: the page origin
await net.auth.restore(); // the Account of the refresh cookie, or null
const account = net.auth.account ?? await net.auth.guest();
await net.auth.upgrade({ username: "toymaker", password: "a long password" }); // keeps the id
const me = await net.http.request<{ id: string }>("GET", "/api/account");
await net.accountSettings.put(settingsText); // the canonical settings document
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
| `NetResponse<T>`                         | `status`, parsed JSON `body` (null for an empty answer), `headers`, raw `text`; `bytes` with `binary`.      |
| `NetClient.projectDocuments(projectId)`  | M08: `list(prefix?)`, `get(id)` (text exactly as stored), `put(id, text, revision)`, `delete`, `history`.   |
| `NetClient.projectAssets(projectId)`     | M08: `list()`, `upload(blob, fileName, assetId?)`, `delete(id)`, `manifest()`, `fetchFile(file)`.           |
| `netErrors`                              | The error catalog TAE8001–TAE8006.                                                                          |
| `netInfo`                                | Package info.                                                                                               |
| generated protocol                       | Message types plus `encodeMessage`/`decodeMessage` (`src/generated/protocol.g.ts`).                         |

- **`createNetClient({ serverUrl?, fetch? })`**: `serverUrl` must be an absolute http(s) URL; it
  defaults to `location.origin` and is TAE8006 where there is none (Deno, workers). Nothing is sent
  until a method is called.
- **`auth`**: `version` bumps on every sign-in, sign-out and Account change; `restore()` resolves
  null when there is no session (it never throws for that: the server answers 204 when no refresh
  cookie arrives, 401 TAE8608 for an unusable one); `upgrade()` needs a signed-in guest; `logout()`
  resolves offline too. A page served by Vite alone gets the same 204 from
  `toyartNoGameServerPlugin` (`@toyart/engine/vite`).
- **`http.request(method, path, { json, body, headers, signal, keepalive })`**: adds
  `Authorization: Bearer <access token>` when signed in, refreshes proactively when the token
  expires within 60 s, and on a 401 TAE8606 refreshes once and retries once. Concurrent requests
  share one in-flight refresh. A `keepalive` request (pagehide) skips both and is sent at once;
  the session refreshes the token 60 s before it expires so that request still has a valid one.
- **`accountSettings`**: the Account's settings document for this server's Project; TAE8003 when
  signed out.
- **`projectDocuments(projectId)`** (M08 §12.1, the editor's saves): `put(id, text, null)` creates
  (`If-None-Match: *`), `put(id, text, revision)` updates (`If-Match`); a 409 TAE8805 resolves to
  `{ ok: false, conflict: true, currentRevision }` instead of throwing, `get` resolves null for 404
  TAE8807; other problems throw TAE8002.
- **`projectAssets(projectId)`** (M08 §12.1, §14.2): uploads send `X-ToyArt-File-Name` lower-cased;
  `manifest()` is the uploads manifest (`assetManifest`, entries with `file: "blobs/sha256-<hex>"`
  relative to `/api/projects/{projectId}/`), and `fetchFile(file)` reads such a blob with the
  access token, so `{ description, fetch: (file) => assets.fetchFile(file) }` is its Asset source.

`@toyart/engine` re-exports the types, `createNetClient` and `AccountOptions`.

## Errors

| Code    | Name                    | Level | Meaning                                                                                                    |
| ------- | ----------------------- | ----- | ---------------------------------------------------------------------------------------------------------- |
| TAE8001 | serverUnavailable       | warn  | The server could not be reached, or the answer was not from a ToyArtEngine server (HTML, no problem body). |
| TAE8002 | requestFailed           | error | The server answered with a problem; `details` carry `status`, `code` (TAE85xx–88xx), `title`, `problems`.  |
| TAE8003 | notSignedIn             | error | A call that needs a session while signed out.                                                              |
| TAE8004 | accountSettingsRejected | warn  | The Account's settings document could not be used (logged by `@toyart/engine`; local settings stay).       |
| TAE8005 | sessionEnded            | warn  | A refresh was rejected with TAE8608 (expired, revoked or reused token); the client signed out locally.     |
| TAE8006 | invalidServerUrl        | error | `serverUrl` is not an absolute http(s) URL, or there is no page origin.                                    |

## Security rules (invariant S2)

- The access token lives only in the closure of `createNetClient`: never in Web Storage, a cookie
  the client writes, or a URL. It travels only in the `Authorization` header.
- The refresh token is the httpOnly `SameSite=Strict` cookie `toyart_refresh` (`Path=/api/auth`)
  the server sets; scripts never see it. `refresh` and `logout` send `X-ToyArt-Csrf: 1`.
- Requests use `credentials: "same-origin"` when `serverUrl` is the page origin and `"include"`
  otherwise. The refresh cookie is `SameSite=Strict`, so a server on **another origin** cannot
  restore sessions in M06: serve the client from the Game server (one origin, S7).
- `no_token_in_url_test.ts` runs a full auth round trip against the fake server and searches every
  URL, body, header and Web Storage entry for the issued tokens, and scans the sources for storage
  APIs.

## Testing

`src/testing/fake_server.ts` is an in-memory fake of the §9.7 routes (guest, register, login,
refresh with rotation and reuse detection, logout, upgrade, the Account and its settings) with
problem bodies, plus (M08) the Project documents with Revisions `r<n>`, uploads, the uploads
manifest and blobs; `putDocument(projectId, id, text)` changes a document behind a client's back. `createFakeServer().fetch` is one browser; `browser()` gives another cookie jar;
`intercept` answers first (outages, delays, HTML from another origin). Pass its `fetch` to
`createNetClient`, or to a headless Game through
`createGame({ headless: true, serverUrl, account: { enabled: true }, net: { fetch } })`.

## Responsibilities (M09 onward)

- WebSocket client and the generated protocol (`src/generated/protocol.g.ts`, MessagePack, JSON
  debug mode).
- Replication of ECS component data; clients simulate the entities they own and the server
  sanity-checks.
- Client-side prediction for owned entities, interpolation for remote ones (server tick 20 Hz).
- Interest management on the client: subscribe to entities in nearby chunks.

## Must NOT

- Import anything but `@toyart/core` (layering test).
- Hand-edit anything in `src/generated/`; change `protocol/schema.ts` and run `deno task codegen`.
- Contain gameplay rules or authoritative validation (that is the C# server).
- Store or log tokens, or put them in URLs (S2).

## Dependencies

- `@toyart/core` only.

npm: `@msgpack/msgpack` (generated protocol).
