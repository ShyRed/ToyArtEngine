# M06 runtime API contract

- Status: accepted for implementation; **binding for M06** (milestone [M06 Server Foundations](../roadmap/m06-server-foundations.md)). Where it disagrees with the M01–M05 contracts, this document wins.
- Date: 2026-11-30
- Toolchain: .NET SDK 11.0.100 (`net11.0`, ASP.NET Core 11), Deno 2.9.5 (TypeScript 6.0.3), Vite 8.3.8, Playwright 1.63.0. Already pinned and now referenced: `Microsoft.Data.Sqlite` 11.0.0 (brings `SQLitePCLRaw.bundle_e_sqlite3` 3.0.5 and the `SQLite` 3.53.4 native package). No other new NuGet or npm package. Not added: YARP, `Microsoft.AspNetCore.Authentication.JwtBearer`, `System.IdentityModel.Tokens.Jwt`, any OpenTelemetry package, Dapper, EF Core (§0.2).

Several engineers implement M06 against this document **in parallel**. It fixes every new public C#
type and member, HTTP route, request and response body, SQL table, configuration key, TS export,
error code and test location of M06. The M01–M05 contracts stay binding for everything this
document does not change. Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M06 adds
are listed in §17.4.

Approach in one paragraph: **the server becomes a real part of every Game, with nothing a Game
Developer has to run besides it.** `builder.AddToyArtEngine()` and `app.MapToyArtEngine()` turn an
ASP.NET Core slim host into the Game server: one origin serves the built client (embedded in the
Native AOT binary in Release, proxied to Vite in Development, WebSocket HMR included), the HTTP API,
and `/healthz` + `/readyz`. State lives in one SQLite file (WAL, plain-SQL migrations, hand-written
repositories, parameterized SQL only) plus a content-addressed blob folder. Accounts are guests or
username/password (PBKDF2-HMAC-SHA256, 600,000 iterations); the server issues short-lived
**HMAC-signed access tokens** held in client memory and **rotating refresh tokens** held only in an
httpOnly cookie and stored hashed. Project content (Levels, Prefabs, Animation Graphs, data
documents and uploaded Assets) is read and written through one API whose backing store is the
Game's `content/` folder in Development (so edits land in git) and SQLite revisions over the
shipped content in Production. Every upload is sniffed by magic bytes and checked for size, image
dimensions and glTF structure before it is stored. On the client, `@toyart/net` restores the
session through the cookie and mirrors the `settings` Data Document (M05) to the Account before
the first Frame. M06 has no WebSockets of its own (M09) and no gameplay traffic.

How to read the signatures (same rules as M01–M05):

- Code blocks are the **public contract**. Implementations may add private or `internal` helpers
  but must not add, rename or change public members without updating this document.
- MUST, MUST NOT and "returns/throws TAEnnnn" are binding, and each one has a test (§16).
- Numbers marked **VERIFIED** were measured on the reference machine (Windows 11) or in CI;
  numbers marked **TUNED** are chosen here, live in one named constant or option and may change
  without a contract change.
- HTTP bodies are JSON (`application/json; charset=utf-8`, camelCase, source-generated
  `System.Text.Json` metadata). Errors use the problem body of §4.4.

## Contents

0. Decisions at a glance (0.1 checks the design rests on, 0.2 considered and not adopted)
1. Invariants
2. Projects and file layout
3. Configuration and options (SRV-20, SEC-10)
4. Hosting: `AddToyArtEngine`, `MapToyArtEngine`, pipeline, problems, extension points (SRV-01, SRV-28)
5. Serving the client, caching and the dev proxy (SRV-02, SRV-03, AST-15, DEV-07)
6. Security headers, rate limits, logging and metrics (SEC-09, SRV-21, SEC-04, SRV-19)
7. Health (SRV-30)
8. Storage: SQLite, migrations, repositories (SRV-10, SRV-11, SEC-12)
9. Accounts and auth (SRV-08, SRV-09, SEC-01, SEC-02, SEC-06)
10. Projects: documents and revisions (SRV-14, SRV-31)
11. Assets: uploads, validation, blobs (SRV-13, SEC-05)
12. Canonical documents in C# (M04 R1–R3 vectors)
13. The client: `@toyart/net` and engine wiring (A11Y-11, CORE-18 mirror)
14. Apps, tasks and the DevHost
15. Errors
16. Tests and CI (QA-09, QA-10, QA-11, SRV-22)
17. Implementation streams; ADRs; doc updates; risks
18. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                      | Decision                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Naming (roadmap risk 1)    | `AddToyArt`/`MapToyArt` and `GET /api/health` are **removed** (pre-alpha, no shim). New: `builder.AddToyArtEngine(configure?)` on `WebApplicationBuilder` returning `ToyArtEngineBuilder`, `app.MapToyArtEngine()` on `WebApplication`; `/healthz` + `/readyz`.                                                                              |
| Token signing (risk 2)     | Hand-written **`tae1`** access tokens: `tae1.<base64url(payload)>.<base64url(HMAC-SHA256)>`, 15 min, validated by a custom `AuthenticationHandler`. Refresh tokens are 256-bit random values in an httpOnly `SameSite=Strict` cookie, stored as SHA-256, rotated on every use with reuse detection per family. ADR 0057.                     |
| Dev proxy (risk 3)         | A **hand-written proxy** (`HttpClient` for HTTP, `ClientWebSocket` for upgrades) for every request no endpoint handles, Development only; the DevHost starts Vite itself when nothing answers on the Vite URL. `deno task dev` runs the DevHost. ADR 0058.                                                                                   |
| SQLite under AOT (risk 4)  | `Microsoft.Data.Sqlite` 11.0.0 → SQLitePCLRaw 3.0.5 ships `e_sqlite3` as a **native library beside the binary** (VERIFIED from the package layout: no static library for Windows or Linux). A published Game is one executable plus that library; the built client is embedded in the executable. CI runs all three RIDs natively. ADR 0059. |
| Player vs Account          | **Account** (identity, credentials, roles, settings; server-persisted), **Player** (a participant in a running Game; M09), **connection** (one transport; M09) are separate; M06 implements Accounts only, and tokens name Accounts. Several Local Players (M20) may share one connection. ADR 0056.                                         |
| Project storage            | One Project per server (`ToyArt:Project:Id`). **Files mode** (default in Development): documents and uploads read and write the Game's `content/` folder, revision = content hash. **Database mode** (default otherwise): SQLite revisions with history over a read-only base folder. Same HTTP API. ADR 0060.                               |
| Server document validation | The server checks the envelope, normalization rules and `DocumentLimits` (M04 §3) and writes **canonical JSON** computed in C# (§12), so files it writes pass `assets:check`. It never validates Component bodies (it does not know a Game's Components); the client and `assets:check` do.                                                  |
| Uploads                    | Raw request body with `X-ToyArt-File-Name`; textures (PNG, JPEG, WebP, KTX2) and meshes (GLB, self-contained glTF) only. Audio and MIDI wait for M14 (their Asset ID prefix does not exist yet).                                                                                                                                             |
| Client session             | Access token in memory only; the cookie restores the session on load; `game.start()` waits (at most 1,500 ms, TUNED) for the restore and the Account's settings, so they apply before the first Frame.                                                                                                                                       |
| Settings mirror            | The Account copy of the `settings` document (per Project) wins at sign-in when it exists; otherwise the local document is uploaded. Later changes upload debounced (1,000 ms, TUNED) and on `pagehide` (`keepalive`).                                                                                                                        |
| WebSockets                 | None in M06. The dev proxy forwards Vite's HMR socket; `/ws` and per-connection message limits (SRV-21 second half) come with M09.                                                                                                                                                                                                           |

### 0.1 Checks the design rests on

- `Microsoft.Data.Sqlite` 11.0.0 resolves to `SQLitePCLRaw.bundle_e_sqlite3` 3.0.5 and `SQLite`
  3.53.4, whose `runtimes/<rid>/native/` hold `e_sqlite3.dll` / `libe_sqlite3.so`; static archives
  exist only for iOS and browser-wasm (VERIFIED, package layout). Windows Native AOT publish needs
  the Visual Studio C++ workload, which the reference machine lacks (VERIFIED), so AOT publishes
  run in CI only (as since M00).
- GitHub-hosted `windows-latest`, `ubuntu-latest` and `ubuntu-24.04-arm` runners publish their own
  RID natively; no cross-compilation toolchain is needed (risk §17.5 if the arm runner is
  unavailable).

### 0.2 Considered and not adopted

| Option                                          | Why not                                                                                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YARP for the dev proxy                          | A large dependency whose configuration path relies on reflection; the proxy is Development-only and needs about 200 lines. ADR 0058.                                                           |
| JWT (`JwtBearer`, IdentityModel)                | Several packages, algorithm negotiation and claims mapping the engine does not need; HMAC tokens with one fixed algorithm are 80 lines and trivially AOT-safe. ADR 0057.                       |
| ASP.NET Core `AddBearerToken` / Data Protection | Tokens encrypted with a key ring that must itself be persisted; SEC-10 wants one signing key from the environment, and refresh rotation with reuse detection needs server-side records anyway. |
| Refresh token in `localStorage`                 | Readable by any script on the origin (XSS steals a 30-day credential). The httpOnly cookie is never visible to scripts and never sent cross-site.                                              |
| Multipart uploads                               | A parser and a second size limit for one file per request; the raw body plus two headers is simpler to validate and to stream to disk.                                                         |
| Embedding SQLite statically                     | No static `e_sqlite3` archive for Windows or Linux in the package; building one is a native toolchain per RID.                                                                                 |
| Server-side Component validation                | The server never loads a Game's TS Components; duplicating them in C# would be a second source of truth.                                                                                       |
| Dapper.AOT / EF Core                            | ADR 0011 stands: hand-written repositories.                                                                                                                                                    |

---

## 1. Invariants

M01's invariants 1–9, M02's P1–P10, M03's U1–U12, M04's D1–D16 and M05's I1–I15 still hold. M06
adds these, each enforced by the test in brackets (§16).

- **S1. SQL lives in repositories only.** Only files under `server/src/ToyArtEngine.Server/Storage/`
  reference `Microsoft.Data.Sqlite` or set `CommandText`; every value reaches SQL as a parameter;
  no `CommandText` is built by interpolation or concatenation with a variable.
  [`Storage/SqlSafetyScanTests.cs`]
- **S2. Secrets never leave the server or reach logs.** Passwords, password hashes, refresh tokens
  and the signing key never appear in a response body, a log message, an exception message or a
  URL; access tokens travel only in the `Authorization` header and refresh tokens only in the
  `toyart_refresh` cookie. [`Auth/SecretLeakTests.cs` (captures logs and bodies of a full auth
  round trip and searches them); `packages/net/src/no_token_in_url_test.ts`]
- **S3. Stored credentials are one-way.** The database holds PBKDF2-HMAC-SHA256 hashes (≥ 600,000
  iterations, 16-byte salt, 32-byte key) and SHA-256 hashes of refresh tokens, never the
  plaintext. [`Auth/PasswordHasherTests.cs`; `Auth/RefreshTokenTests.cs`]
- **S4. Every write is authorized on the server.** Every `/api` endpoint except `/api/auth/guest`,
  `/api/auth/register`, `/api/auth/login`, `/api/auth/refresh` and `/api/auth/logout` requires an
  authenticated Account; every Project write requires the `editor` permission on that Project
  (§9.6). A route-table test enumerates every mapped endpoint and fails on one without an explicit
  policy. [`Hosting/EndpointPolicyTests.cs`]
- **S5. Nothing unvalidated is stored.** An upload is stored only after sniffing, size, dimension
  and structure checks all pass (§11.2); a document only after envelope, normalization and limit
  checks (§10.3). Rejected bytes never touch the blob folder or `content/`.
  [`Assets/UploadValidationTests.cs`; `Projects/DocumentValidationTests.cs`]
- **S6. Startup fails loudly, never half-configured.** Invalid options, a missing signing key
  outside Development and Testing, a failed migration and a database newer than the server each
  stop startup with one `ToyArtException` naming every problem (TAE8501, TAE8503, TAE8701,
  TAE8702). [`Configuration/OptionsValidationTests.cs`; `Storage/MigrationRunnerTests.cs`; QA-11
  negative smoke]
- **S7. One origin.** Client files, the API and health endpoints are served from one origin in
  every mode; the server never sets CORS headers. [`Hosting/SingleOriginTests.cs`]
- **S8. Native AOT clean.** `ToyArtEngine.Server` builds with `IsAotCompatible` and the DevHost
  publishes for `win-x64`, `linux-x64` and `linux-arm64` with zero trim or AOT warnings
  (warnings are errors); JSON uses source-generated metadata only; configuration binding uses the
  binder source generator. [CI `aot` job, §16.4]
- **S9. Settings never brick a Game (extends I11).** An unreachable server, a 4xx/5xx answer, an
  invalid Account settings document or a timeout leaves the Game running on its local settings
  with one warning (TAE8001, TAE8004); the first Frame is never delayed more than
  `restoreTimeoutMs`. [`packages/engine/src/net/account_settings_test.ts`]
- **S10. Development conveniences stay in Development.** The dev proxy, the Vite child process,
  the generated ephemeral signing key and the implicit editor permission (§9.6) exist only when
  the host environment is `Development`. [`Hosting/EnvironmentGateTests.cs`]

---

## 2. Projects and file layout

### `server/src/ToyArtEngine.Server/` (feature folders; namespaces follow folders)

```text
ToyArtEngine.Server.csproj         + EnableConfigurationBindingGenerator, InternalsVisibleTo(ToyArtEngine.Server.Tests),
                                     PackageReference Microsoft.Data.Sqlite, EmbeddedResource Storage/Migrations/*.sql
Hosting/                           ToyArtEngineHostingExtensions.cs (AddToyArtEngine, MapToyArtEngine), ToyArtEngineBuilder.cs,
                                   ToyArtProblem.cs, ProblemResults.cs, EndpointPolicies.cs, ToyArtJsonContext.cs (moved here)
Configuration/                     ToyArtOptions.cs (moved, extended), ToyArtOptionsValidator.cs, SigningKeyResolver.cs
Client/                            ClientFileProviders.cs (embedded + directory), ClientFilesMiddleware.cs (static, caching, SPA fallback)
Dev/                               ViteDevProxy.cs (HTTP + WebSocket), ViteProcess.cs (child process)
Security/                          SecurityHeadersMiddleware.cs, RateLimitSetup.cs
Health/                            IReadinessCheck.cs, HealthEndpoints.cs, DatabaseReadinessCheck.cs
Diagnostics/                       ToyArtErrorCodes.cs (+ M06 codes), ToyArtException.cs, ToyArtLogCategories.cs (+ Server, Auth, Storage, Assets), ToyArtMetrics.cs
Storage/                           SqliteDatabase.cs, MigrationRunner.cs, Migrations/0001_init.sql,
                                   AccountRepository.cs, RefreshTokenRepository.cs, AccountSettingsRepository.cs,
                                   ProjectMemberRepository.cs, AssetRepository.cs, DocumentRepository.cs
Auth/                              IAuthProvider.cs, PasswordAuthProvider.cs, PasswordHasher.cs, PasswordPolicy.cs, AccessTokens.cs,
                                   ToyArtAuthenticationHandler.cs, RefreshTokens.cs, LoginThrottle.cs, AuthEndpoints.cs, ToyArtPolicies.cs
Accounts/                          AccountEndpoints.cs (account, settings, admin roles), AccountDto.cs
Projects/                          ProjectEndpoints.cs, IDocumentStore.cs, FileDocumentStore.cs, DatabaseDocumentStore.cs, DocumentIds.cs
Assets/                            AssetEndpoints.cs, UploadValidator.cs, FormatSniffer.cs, ImageHeaders.cs, GltfValidator.cs, BlobStore.cs, ContentUploadWriter.cs
Documents/                         CanonicalJson.cs, CanonicalMessagePack.cs, DocumentNormalizer.cs, DocumentLimits.cs
Generation/, World/                unchanged
EngineVersion.cs                   unchanged; HealthResponse.cs removed
```

Removed: `ToyArtServiceCollectionExtensions.cs`, `ToyArtEndpointRouteBuilderExtensions.cs`,
`HealthResponse.cs` (and `GET /api/health`).

### Other C# projects

- `server/hosts/ToyArtEngine.DevHost/`: `Program.cs` (§14.1), `appsettings*.json`, csproj embeds
  `apps/sandbox/dist/**` in Release (§5.1).
- `server/tests/ToyArtEngine.Server.Tests/`: references `ToyArtEngine.Server` directly as well
  (internals), adds `TestServer/ToyArtTestHost.cs` (§16.1) and the folders of §16.
- `templates/content/toyart-game/Server/Program.cs` + `appsettings.json`: renamed calls only (the
  full template is M07).

### `packages/net/` (stub becomes real)

```text
mod.ts                  public API (§13.1) + the generated protocol re-export (unchanged)
src/net_errors.ts       netErrors (TAE8001–TAE8006)
src/http_client.ts      createHttpClient: base URL, auth header, one refresh retry, problem parsing
src/auth.ts             createNetAuth: guest, register, login, upgrade, logout, restore, onChange
src/account_settings.ts accountSettingsApi: get / put the Account's settings document text
src/net_client.ts       createNetClient: composes the three
src/testing/fake_server.ts  an in-memory fake of the §4–§10 routes used by every TS test
src/generated/protocol.g.ts  unchanged
```

`@toyart/net` imports only `@toyart/core`. `@toyart/engine` imports `@toyart/net` (new layering
entry `engine → net`).

### `packages/engine/` (additions)

`src/net/net_glue.ts` (session restore, settings mirror, `net` Resource wiring),
`src/net/account_settings_test.ts`, `src/automation_net.ts` (`__toyart.net()`),
`src/settings/settings_store.ts` (`adopt` seam, §13.3), `game_options.ts` (`account`), `mod.ts`
(re-exports, §13.4).

### Apps and tools

`apps/sandbox/src/ui/account_screen.ts` (+ test), `apps/sandbox/e2e/server.e2e.ts`,
`tools/server/aot_smoke.ts` (+ test), `tools/server/dev.ts` is **not** added (the DevHost starts
Vite itself), `deno.json` tasks (§14.2).

Implementation note (stream A): internal types the tree above does not name:
`Configuration/ProjectStorageModes` (the files/database default rule),
`Hosting/ClientFallbackMiddleware`, `Hosting/UnhandledExceptionMiddleware` and
`Hosting/ToyArtLogging`. `Hosting/EndpointPolicies` is a static class holding the S4 allow-list and
a `Violations()` check.

Implementation note (stream E): the engine wiring also touches `engine_plugin.ts` (the `net`
Resource and `EngineWiring.net`), `game.ts` (`GameBase.net`), `game_handle.ts` (restore at the top
of `start()`, `awaitAccountRestore()` before the first Frame, glue disposal in `stop()`) and
`automation.ts` (`ToyArtAutomation` extends `NetAutomation`), and adds the internal files
`engine/src/net/settings_mirror.ts`, `engine/src/settings/settings_adopt.ts`,
`net/src/session.ts` and `net/src/testing/fake_routes.ts`.

Implementation note (integration): the Vite side of the client gains
`packages/assets/vite/no_game_server_plugin.ts` (`toyartNoGameServerPlugin`, re-exported by
`@toyart/engine/vite`; see §13.3).

---

## 3. Configuration and options (SRV-20, SEC-10)

All engine settings live in the configuration section **`ToyArt`** (`appsettings.json`,
`appsettings.<Environment>.json`, environment variables, command line, user secrets in
Development). Environment variables use the standard double-underscore form, case-insensitively:
`TOYART__AUTH__SIGNINGKEY`, `TOYART__STORAGE__DATABASEPATH`. `AddToyArtEngine` binds the section
with the configuration binder source generator (`EnableConfigurationBindingGenerator` in the
library), then applies `configure`, then validates once at startup (`ValidateOnStart`).

```csharp
namespace ToyArtEngine.Server;

/// <summary>Root of the "ToyArt" configuration section.</summary>
public sealed class ToyArtOptions
{
    public const string SectionName = "ToyArt";
    // Unchanged from M00: MaxPlayersPerRoom (8), MaxPlayersPerWorld (64), TickRateHz (20), ChunkSizeMeters (64).
    // DatabasePath moves to Storage.DatabasePath.
    public StorageOptions Storage { get; set; } = new();
    public AuthOptions Auth { get; set; } = new();
    public ProjectOptions Project { get; set; } = new();
    public UploadOptions Uploads { get; set; } = new();
    public RateLimitOptions RateLimits { get; set; } = new();
    public SecurityOptions Security { get; set; } = new();
    public ClientOptions Client { get; set; } = new();
    public DevOptions Dev { get; set; } = new();
    public LoggingOptions Logging { get; set; } = new();
}

public sealed class StorageOptions
{
    /// <summary>SQLite file; relative to the content root. Default "toyart.db".</summary>
    public string DatabasePath { get; set; } = "toyart.db";
    /// <summary>Blob folder for uploads (never inside the web root); relative to the content root. Default "toyart-data".</summary>
    public string DataRoot { get; set; } = "toyart-data";
}

public sealed class AuthOptions
{
    /// <summary>Base64 HMAC key, at least 32 bytes after decoding. Required outside Development/Testing (TAE8501).</summary>
    public string? SigningKey { get; set; }
    /// <summary>Optional previous key, still accepted for validation (key rotation).</summary>
    public string? PreviousSigningKey { get; set; }
    public TimeSpan AccessTokenLifetime { get; set; } = TimeSpan.FromMinutes(15);
    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);
    /// <summary>PBKDF2 iterations; the validator rejects values below 600,000.</summary>
    public int PasswordIterations { get; set; } = 600_000;
    public int PasswordMinLength { get; set; } = 10;
    /// <summary>Consecutive failures before the first lockout. TUNED 5.</summary>
    public int LockoutThreshold { get; set; } = 5;
    /// <summary>First lockout; doubles per further failure up to LockoutMax. TUNED 30 s / 15 min.</summary>
    public TimeSpan LockoutBase { get; set; } = TimeSpan.FromSeconds(30);
    public TimeSpan LockoutMax { get; set; } = TimeSpan.FromMinutes(15);
    /// <summary>Usernames that receive the admin role when they sign in (bootstrap). Default empty.</summary>
    public List<string> Admins { get; set; } = [];
    /// <summary>Development only: every Account has the editor permission on the Project. Default true.</summary>
    public bool DevelopmentEditors { get; set; } = true;
}

public sealed class ProjectOptions
{
    /// <summary>Project id: kebab segment [a-z0-9][a-z0-9-]{0,39}. Default "game".</summary>
    public string Id { get; set; } = "game";
    /// <summary>The Game's content folder (files mode: read/write; database mode: read-only base). Relative to the content root. Default null.</summary>
    public string? ContentRoot { get; set; }
    /// <summary>"files", "database" or null = files in Development, database otherwise.</summary>
    public string? Storage { get; set; }
}

public sealed class UploadOptions
{
    public long MaxBytes { get; set; } = 50L * 1024 * 1024;
    public int MaxImageDimension { get; set; } = 8192;
}

public sealed class RateLimitOptions
{
    /// <summary>Requests per minute per client IP, all routes. TUNED 600.</summary>
    public int PerIpPerMinute { get; set; } = 600;
    /// <summary>Requests per minute per client IP on guest/register/login/refresh. TUNED 20.</summary>
    public int AuthPerIpPerMinute { get; set; } = 20;
    /// <summary>Requests per minute per Account on authenticated /api routes. TUNED 300.</summary>
    public int PerAccountPerMinute { get; set; } = 300;
    /// <summary>Uploads per minute per Account. TUNED 30.</summary>
    public int UploadsPerAccountPerMinute { get; set; } = 30;
}

public sealed class SecurityOptions
{
    /// <summary>The Content-Security-Policy of served HTML (§6.1); null = the engine default.</summary>
    public string? ContentSecurityPolicy { get; set; }
    /// <summary>Send HSTS on HTTPS responses outside Development. Default true.</summary>
    public bool Hsts { get; set; } = true;
}

public sealed class ClientOptions
{
    /// <summary>A folder with the built client (overrides an embedded client). Relative to the content root. Default null.</summary>
    public string? Directory { get; set; }
}

public sealed class DevOptions
{
    /// <summary>Development: where Vite listens. Default "http://localhost:5173".</summary>
    public string ViteUrl { get; set; } = "http://localhost:5173";
    /// <summary>Development: command that starts Vite when ViteUrl does not answer; null = never start it.</summary>
    public string? ViteCommand { get; set; }
    /// <summary>Arguments of ViteCommand.</summary>
    public List<string> ViteArguments { get; set; } = [];
    /// <summary>Working directory of ViteCommand; relative to the content root.</summary>
    public string? ViteWorkingDirectory { get; set; }
}

public sealed class LoggingOptions
{
    /// <summary>JSON console logs; null = JSON outside Development.</summary>
    public bool? Json { get; set; }
}
```

Validation (`ToyArtOptionsValidator`, `IValidateOptions<ToyArtOptions>`, AOT-safe, no data
annotations) collects **every** problem and throws one **TAE8503** listing them as
`- <path>: <message>` lines: non-positive limits and lifetimes, `PasswordIterations < 600000`,
`PasswordMinLength < 10`, an invalid `Project.Id`, `Project.Storage` not `files`/`database`,
`files` mode without `ContentRoot`, an invalid `ViteUrl`, a `SigningKey` that is not base64 or
shorter than 32 bytes. **Signing key resolution** (`SigningKeyResolver`): configured key → used;
missing in `Development` or `Testing` → a random 32-byte key per process plus one warning log
("access tokens do not survive a restart; refresh cookies do"); missing in any other environment →
**TAE8501** at startup (Fix names `TOYART__AUTH__SIGNINGKEY` and `openssl rand -base64 32`). The
key is never logged (S2).

Implementation note (stream A): `ToyArtOptionsValidator` (an `IValidateOptions`, no data
annotations, registered with `ValidateOnStart`) collects every problem and throws one TAE8503
`ToyArtException` made of `- path: message` lines itself, instead of returning a failed
`ValidateOptionsResult`, so startup fails with the TAE code (S6). `MapToyArtEngine` reads the
options and resolves `SigningKeyResolver` before it runs migrations, so TAE8503 and TAE8501 come
first. Rules beyond the table: Storage paths must not be empty; `LockoutBase`, `LockoutMax` and
`LockoutThreshold` must be positive; `PreviousSigningKey` gets the same base64/32-byte check as
`SigningKey`; a whitespace-only `Security:ContentSecurityPolicy` is rejected; a whitespace
`SigningKey` counts as missing.

Implementation note (stream C, integration): stream C resolved the keys a second time in
`Auth/SigningKeys` (with its own warning). At integration `SigningKeys` became a holder that takes
`CurrentKey` and `PreviousKey` from `SigningKeyResolver`, which alone owns TAE8501, the format
checks (through the validator) and the one warning about a generated key.

---

## 4. Hosting (SRV-01, SRV-28)

### 4.1 API

```csharp
namespace Microsoft.AspNetCore.Builder;

/// <summary>Turns an ASP.NET Core host into a ToyArtEngine Game server.</summary>
public static class ToyArtEngineHostingExtensions
{
    /// <summary>
    /// Registers options (bound from "ToyArt", then <paramref name="configure"/>, validated at startup),
    /// storage, auth, the Project and Asset stores, health checks, rate limits, compression, JSON
    /// metadata, logging and metrics. Call once, before Build().
    /// </summary>
    public static ToyArtEngineBuilder AddToyArtEngine(this WebApplicationBuilder builder, Action<ToyArtOptions>? configure = null);

    /// <summary>
    /// Runs migrations, then adds the middleware (§4.2) and maps every engine endpoint. Call once,
    /// after Build() and before the Game's own endpoints.
    /// </summary>
    public static WebApplication MapToyArtEngine(this WebApplication app);
}

namespace ToyArtEngine.Server;

/// <summary>Fluent engine configuration returned by AddToyArtEngine.</summary>
public sealed class ToyArtEngineBuilder
{
    public IServiceCollection Services { get; }
    public IConfiguration Configuration { get; }
    public IHostEnvironment Environment { get; }
    /// <summary>Serves the client from embedded resources whose names start with <paramref name="prefix"/> (§5.1).</summary>
    public ToyArtEngineBuilder UseEmbeddedClient(Assembly assembly, string prefix = "toyart-client/");
    /// <summary>Adds a sign-in method (§9.3); same as registering IAuthProvider in DI.</summary>
    public ToyArtEngineBuilder AddAuthProvider<TProvider>() where TProvider : class, IAuthProvider;
    /// <summary>Adds a /readyz check (§7); same as registering IReadinessCheck in DI.</summary>
    public ToyArtEngineBuilder AddReadinessCheck<TCheck>() where TCheck : class, IReadinessCheck;
}
```

`AddToyArtEngine` works on `WebApplication.CreateSlimBuilder` (it adds what the slim builder
leaves out: routing, authentication and authorization, the rate limiter, response compression).
A second call throws `InvalidOperationException` ("AddToyArtEngine was already called").

Implementation note (stream A): `AddToyArtEngine` invokes the `configure` callback twice: once on
the bound options (as usual) and once on a snapshot that picks the console log format before the
container exists. `ToyArtEngineHostingExtensions` is `public static partial class` (for
`[LoggerMessage]`); its public members are unchanged.

### 4.2 Pipeline order (`MapToyArtEngine`)

1. Run migrations synchronously (§8.2); a failure throws (S6).
2. `UseForwardedHeaders` only when `ASPNETCORE_FORWARDEDHEADERS_ENABLED` is set (standard).
3. Exception handler: an unhandled exception becomes a 500 problem (**TAE8504**, no stack trace in
   the body outside Development) and one error log.
4. Security headers (§6.1), applied through `Response.OnStarting` so every response carries them.
5. `UseHsts` outside Development when `Security.Hsts` (HTTPS requests only, by ASP.NET's rule).
6. Response compression (Brotli and gzip, `EnableForHttps = true`; text, JSON, JavaScript, CSS,
   WASM).
7. `UseRateLimiter` (§6.2).
8. `UseAuthentication`, `UseAuthorization`.
9. Endpoints: `/healthz`, `/readyz` (§7), `/api/auth/*` (§9), `/api/account*`, `/api/admin/*`
   (§9.7), `/api/projects/{projectId}/*` (§10, §11).
10. Client fallback (§5): the dev proxy in Development, otherwise client files with SPA fallback.
    Unknown `/api/*` paths always get a 404 problem (**TAE8505**), never the SPA page or the proxy.

Endpoints are minimal APIs compiled by the Request Delegate Generator
(`<EnableRequestDelegateGenerator>true</EnableRequestDelegateGenerator>` in the library) or plain
`RequestDelegate`s; no reflection-based binding. Every endpoint declares a policy (S4):
`AllowAnonymous()` or one of `ToyArtPolicies.*` (§9.6).

Implementation note (stream A): the order is forwarded headers, exception handler, security
headers, HSTS, compression, `UseRouting`, `UseWebSockets` (Development only), `UseAuthentication`,
`UseRateLimiter`, `UseAuthorization`, client fallback, endpoints. Authentication runs before the
rate limiter because `toyart-account` and `toyart-upload` partition by Account id, which is known
only after authentication; `UseRouting` is explicit so the limiter policies and the fallback see
the matched endpoint. The client fallback (`ClientFallbackMiddleware`) sits before endpoint
execution but acts only when `context.GetEndpoint()` is null, because `WebApplication` runs the
endpoints at the end of the pipeline; Game endpoints mapped after `MapToyArtEngine` still match
first. A path that exists with another method gets ASP.NET's 405, not TAE8505.

### 4.3 Extension points (SRV-28)

Game Developers extend the server with standard DI and routing, after `AddToyArtEngine` and after
`MapToyArtEngine`:

| Extension                          | How                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Services                           | `builder.Services.Add…` as usual.                                                                                          |
| HTTP endpoints                     | `app.MapGet("/api/game/…", …).RequireAuthorization(ToyArtPolicies.Player)`; the `/api/game/` prefix is reserved for Games. |
| Sign-in methods                    | `IAuthProvider` (§9.3) through `AddAuthProvider<T>()` or DI.                                                               |
| Readiness                          | `IReadinessCheck` (§7) through `AddReadinessCheck<T>()` or DI.                                                             |
| Rule Handlers, Critical Generators | Their interfaces arrive with M10 and M12 and register the same way (DI); the Generator registry adds a readiness check.    |

Public services a Game may resolve: `IAccountDirectory` and `ToyArtMetrics` (§6.4). Repositories
and stores stay `internal`.

```csharp
namespace ToyArtEngine.Server.Accounts;

public sealed record AccountInfo(string Id, string DisplayName, string? Username, bool Guest,
    IReadOnlyList<string> Roles, DateTimeOffset CreatedAt, DateTimeOffset LastSeenAt);

/// <summary>Read-only Account lookup for Game code.</summary>
public interface IAccountDirectory
{
    ValueTask<AccountInfo?> FindAsync(string accountId, CancellationToken cancellationToken);
}
```

### 4.4 Problems (error responses)

Every error response is `application/problem+json`:

```json
{
  "type": "https://github.com/ShyRed/ToyArtEngine/blob/main/docs/errors.md#tae8603",
  "title": "Weak password",
  "status": 422,
  "code": "TAE8603",
  "detail": "The password does not meet the password policy.\nWhy: …\nFix: …",
  "problems": [{ "path": "password", "message": "must have at least 10 characters" }]
}
```

`code` is the stable TAE code (§15); `detail` is the what/Why/Fix text of the matching
`ToyArtException` (never secrets, S2); `problems` is present for validation errors only;
`retryAfterSeconds` is added to 429 answers (next to the `Retry-After` header).

```csharp
namespace ToyArtEngine.Server.Hosting;
public sealed record ToyArtProblem(string Type, string Title, int Status, string Code, string Detail,
    IReadOnlyList<ToyArtProblemItem>? Problems = null, int? RetryAfterSeconds = null);
public sealed record ToyArtProblemItem(string Path, string Message);
```

---

## 5. Serving the client, caching and the dev proxy (SRV-02, SRV-03, AST-15, DEV-07)

### 5.1 Client sources

Precedence: `ToyArt:Client:Directory` (a folder) > `UseEmbeddedClient(...)` > none. In
Development the dev proxy (§5.3) replaces client files entirely. With no client outside
Development the server still runs its API and logs **TAE8506** once at startup (warn).

**Embedded client.** The DevHost csproj embeds `apps/sandbox/dist/**` in `Release` when that
folder exists (`ToyArtClientDist` property, default
`$(MSBuildThisFileDirectory)../../../apps/sandbox/dist/`), each file as an `EmbeddedResource` with
`LogicalName="toyart-client/%(RecursiveDir)%(Filename)%(Extension)"` (forward slashes).
`ClientFileProviders.Embedded(assembly, prefix)` is a hand-written `IFileProvider` over
`GetManifestResourceNames()` (no `Microsoft.Extensions.FileProviders.Embedded` package). A Release
build without `dist/` embeds nothing and prints an MSBuild message (importance high, not a
warning): "ToyArtEngine: apps/sandbox/dist not found; run `deno task build` first to embed the
client".

Implementation note (stream A): when `ToyArt:Client:Directory` names a folder that does not exist,
the server treats it as "no client" and logs TAE8506 once; it does not fail startup.

### 5.2 Static serving and caching (SRV-02, AST-15)

`ClientFilesMiddleware` handles GET and HEAD:

| Request                                                                     | Answer                                                                                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| An existing file under `assets/` (Vite's hashed output)                     | 200, `Cache-Control: public, max-age=31536000, immutable`, strong `ETag` (first 16 bytes of the SHA-256 of the file, hex, computed once) |
| Any other existing file (`index.html`, `content/**`, `favicon.ico`, …)      | 200, `Cache-Control: no-cache`, the same kind of `ETag`; a matching `If-None-Match` → 304                                                |
| A path without an extension whose `Accept` contains `text/html` (SPA route) | 200 `index.html`, `no-cache`                                                                                                             |
| Anything else                                                               | 404 (empty body)                                                                                                                         |

Content types come from a fixed table (`.html .js .mjs .css .json .wasm .png .jpg .jpeg .webp
.ktx2 .glb .gltf .bin .ico .txt .woff2 .map`); any other extension is served as
`application/octet-stream` with `Content-Disposition: attachment`. Paths are normalized (no `..`,
no backslash, no empty or dot segment) before lookup. Compression applies per §4.2. Cache Storage
on the client (the optional half of AST-15) is deferred (§18).

### 5.3 Dev proxy (SRV-03, DEV-07)

Development only (S10). Every request that reaches the client fallback is forwarded to
`Dev.ViteUrl`:

- **HTTP:** method, path, query, body and headers are copied except hop-by-hop headers
  (`Connection`, `Keep-Alive`, `Transfer-Encoding`, `Upgrade`, `Proxy-*`, `TE`, `Trailer`);
  `Host` becomes the Vite host; `X-Forwarded-Host` and `X-Forwarded-Proto` are added. The response
  streams back with its status and headers (minus hop-by-hop); §6.1 headers are applied on top
  with the Development CSP. One `HttpClient` (`SocketsHttpHandler`, no redirects, no cookies, no
  automatic decompression) lives as long as the app.
- **WebSocket:** an upgrade request is accepted with the subprotocol the browser asked for (Vite's
  HMR uses `vite-hmr`) once a `ClientWebSocket` to the matching `ws://` URL connected; frames are
  pumped both ways until either side closes, keeping text/binary type and the close status.
- **Vite down:** a 502 `text/html` page "Waiting for Vite" with the **TAE8507** text and
  `<meta http-equiv="refresh" content="1">`, plus one warning log per outage.

**Vite child process** (`ViteProcess`, Development only): at startup, if `Dev.ViteCommand` is set
and a TCP connect to the Vite URL fails within 300 ms (TUNED), the server starts
`ViteCommand ViteArguments…` in `ViteWorkingDirectory`, forwards its output lines to the log
category `ToyArtEngine.Server` (prefix `vite:`), and kills the whole process tree on
`ApplicationStopping`. If Vite already answers (someone ran `deno task dev:vite`), nothing is
started. Vite's HMR client connects to the origin that served `/@vite/client`, so HMR runs through
the proxy without Vite configuration changes; `apps/sandbox/vite.config.ts` keeps port 5173 and
`strictPort`.

---

## 6. Security headers, rate limits, logging and metrics

### 6.1 Security headers (SEC-09)

On **every** response (API, health, client files, proxy, errors):

| Header                       | Value                                                                     |
| ---------------------------- | ------------------------------------------------------------------------- |
| `X-Content-Type-Options`     | `nosniff`                                                                 |
| `Referrer-Policy`            | `strict-origin-when-cross-origin`                                         |
| `X-Frame-Options`            | `SAMEORIGIN`                                                              |
| `Cross-Origin-Opener-Policy` | `same-origin`                                                             |
| `Content-Security-Policy`    | on `text/html` responses: `Security.ContentSecurityPolicy` or the default |
| `Strict-Transport-Security`  | `max-age=31536000` on HTTPS outside Development (`UseHsts`)               |

Default CSP (`ToyArtSecurityDefaults.ContentSecurityPolicy`, public const):
`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:;
worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'self'`. Development adds `ws: wss:` to `connect-src` (HMR).
`'wasm-unsafe-eval'` is required by Rapier and the mesh/texture decoders; `'unsafe-inline'` for
styles by three.js, the Overlay and Vite's style injection (scripts stay strict). If the sandbox
or demo needs more, the stream widens the default here with a reason; the `server` e2e (§16.3)
fails on any `securitypolicyviolation` event.

Implementation note (stream A): in Development the default CSP gains `ws: wss:` in `connect-src`
(Vite's HMR socket) only when `Security:ContentSecurityPolicy` is unset; a configured CSP is used
exactly as written in every environment. On non-HTML answers a `Content-Security-Policy` header
that came from upstream (Vite) is removed.

### 6.2 Rate limits (SRV-21, SEC-04)

ASP.NET Core's rate limiter, fixed one-minute windows, `QueueLimit = 0`:

| Policy           | Partition                                        | Limit option                 | Applies to                                                   |
| ---------------- | ------------------------------------------------ | ---------------------------- | ------------------------------------------------------------ |
| global limiter   | client IP (`RemoteIpAddress`; "unknown" if null) | `PerIpPerMinute`             | every request except `/healthz`, `/readyz` and the dev proxy |
| `toyart-auth`    | client IP                                        | `AuthPerIpPerMinute`         | guest, register, login, refresh                              |
| `toyart-account` | Account id (IP when anonymous)                   | `PerAccountPerMinute`        | every authenticated `/api` endpoint                          |
| `toyart-upload`  | Account id                                       | `UploadsPerAccountPerMinute` | asset uploads                                                |

A rejection is a 429 problem **TAE8502** with `Retry-After` (seconds to the end of the window).
WebSocket message limits come with M09 (§18).

Implementation note (stream A): `toyart-account` is not a named policy but the second half of a
chained global limiter: per Account id (per IP when anonymous) on every `/api` endpoint without
`IAllowAnonymous` metadata, so every authenticated `/api` endpoint, the Game's included, is covered
without `RequireRateLimiting`. `toyart-auth` and `toyart-upload` are named policies
(`RateLimitSetup.AuthPolicy`, `RateLimitSetup.UploadPolicy`); the auth and upload routes use these
constants. The global per-IP limit exempts health (`DisableRateLimiting`) and dev-proxy requests
(Development, no endpoint, not `/api`).

### 6.3 Logging (SRV-19)

New `ILogger` categories in `ToyArtLogCategories`: `Server` (`ToyArtEngine.Server`: hosting, dev
proxy, Vite), `Auth`, `Storage`, `Assets` (TS names `server`, `auth`, `storage`, `assets`; `All`
grows). JSON console (`AddJsonConsole`, UTC ISO timestamps) when `Logging.Json` is true or null
outside Development; the simple console otherwise. Messages use structured values (`{AccountId}`,
`{AssetId}`, `{Code}`) and never secrets (S2). A logged `ToyArtException` puts its code first.

Implementation note (integration): stream C logged under `ForCategory("auth")` and stream D under
`ForCategory("assets")` before stream A added `ToyArtLogCategories.Server`, `Auth`, `Storage` and
`Assets`; every call site now uses the constants (same values). The TS side keeps no list of
categories that mirrors C#, so nothing changed there.

### 6.4 Metrics (SRV-19)

```csharp
namespace ToyArtEngine.Server.Diagnostics;
/// <summary>The engine's System.Diagnostics.Metrics instruments (meter "ToyArtEngine"), a DI singleton.</summary>
public sealed class ToyArtMetrics
{
    public const string MeterName = "ToyArtEngine";
}
```

Instrument names are API: `toyart.accounts.created` (counter, tag `kind`: `guest`/`registered`),
`toyart.auth.signins` (counter, tags `provider`, `result`: `success`/`failure`/`locked`),
`toyart.auth.refreshes` (counter, tag `result`: `rotated`/`rejected`/`reused`),
`toyart.uploads.bytes` (counter), `toyart.uploads.rejected` (counter, tag `code`),
`toyart.documents.saved` (counter, tag `mode`: `files`/`database`),
`toyart.storage.migration.duration` (histogram, ms). OpenTelemetry export is the Game's choice
(its own exporter packages plus `AddMeter(ToyArtMetrics.MeterName)`), documented in the server
README; the engine references no OpenTelemetry package. Tick, Player and generation instruments
arrive with M09 and M12.

Implementation note (streams A, C, D, integration): the instrument-name constants of
`ToyArtMetrics` are internal (the public API stays `MeterName`), and features record through
internal `Record…` methods. Streams C and D first created their instruments in their own classes
(`AuthMetrics`, `ContentMetrics`) on the same meter; at integration every instrument moved into
`ToyArtMetrics` so each exists once, and `AuthMetrics` kept only the tag values.

---

## 7. Health (SRV-30)

```csharp
namespace ToyArtEngine.Server.Health;
/// <summary>A condition /readyz waits for (database migrated; later: Generators registered, accepting Players).</summary>
public interface IReadinessCheck
{
    string Name { get; }
    ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken);
}
```

| Route      | Auth      | Answer                                                                                                                                                   |
| ---------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/healthz` | anonymous | 200 `{"status":"ok"}` whenever the process serves requests; no version, no details.                                                                      |
| `/readyz`  | anonymous | 200 `{"status":"ready","checks":[{"name":"database","ready":true}]}` when every check passes; 503 with `"status":"unready"` and the same list otherwise. |

Built-in check `database`: migrations completed and `SELECT 1` succeeds. Both routes skip rate
limits, answer `Cache-Control: no-store` and accept GET and HEAD.

---

## 8. Storage: SQLite, migrations, repositories (SRV-10, SRV-11, SEC-12)

### 8.1 Connections

`SqliteDatabase` (internal singleton) owns the connection string
(`Data Source=<DatabasePath>;Cache=Private;Pooling=True;Foreign Keys=True`) and opens one
`SqliteConnection` per operation; every new connection runs `PRAGMA busy_timeout=5000;` and the
database is switched to `PRAGMA journal_mode=WAL;` once at startup (`synchronous=NORMAL`). The
folder of `DatabasePath` and `DataRoot` are created when missing; a path that cannot be created or
opened is **TAE8703** at startup. Timestamps are stored as ISO 8601 UTC text (`"O"` format), ids as
text, hashes as lower-case hex text.

### 8.2 Migrations

- Files: `Storage/Migrations/NNNN_<slug>.sql` (four digits, kebab or snake slug), embedded
  resources; the runner sorts them by number. Numbers are never reused or renumbered; a shipped
  migration is never edited (a test pins the SHA-256 of every file in
  `Storage/MigrationHashes.cs`, updated only when a new file is added).
- Table `schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`,
  created by the runner if missing.
- At startup (`MapToyArtEngine` step 1) every migration whose number is not in the table runs in
  **its own transaction** together with its `schema_migrations` row; a failure rolls that
  migration back and throws **TAE8701** (file name, SQLite message). A database whose table names a
  version this server does not have throws **TAE8702** (the server is older than the database).
- Duration is recorded in `toyart.storage.migration.duration`.

### 8.3 `0001_init.sql` (final; written by stream 0)

```sql
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,                 -- UUIDv7, lower-case text
  username      TEXT UNIQUE,                      -- lower-case; NULL for guests
  display_name  TEXT NOT NULL,
  password_hash TEXT,                             -- "pbkdf2-sha256$<iterations>$<salt b64>$<key b64>"; NULL for guests
  roles         TEXT NOT NULL DEFAULT 'player',   -- space-separated, sorted: "admin editor player"
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT
);

CREATE TABLE external_logins (
  provider    TEXT NOT NULL,
  external_id TEXT NOT NULL,
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, external_id)
);

CREATE TABLE sessions (                           -- one refresh-token family = one sign-in
  id         TEXT PRIMARY KEY,                    -- UUIDv7
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX sessions_account ON sessions(account_id);

CREATE TABLE refresh_tokens (
  token_hash TEXT PRIMARY KEY,                    -- SHA-256 of the token bytes, hex
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);
CREATE INDEX refresh_tokens_session ON refresh_tokens(session_id);

CREATE TABLE account_settings (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  document   TEXT NOT NULL,                       -- canonical JSON of the settings document
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, project_id)
);

CREATE TABLE project_members (
  project_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  PRIMARY KEY (project_id, account_id)
);

CREATE TABLE assets (
  project_id TEXT NOT NULL,
  asset_id   TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('texture', 'mesh')),
  media_type TEXT NOT NULL,
  file_name  TEXT NOT NULL,
  sha256     TEXT NOT NULL,
  size       INTEGER NOT NULL,
  width      INTEGER,
  height     INTEGER,
  created_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, asset_id)
);
CREATE INDEX assets_sha256 ON assets(sha256);

CREATE TABLE document_revisions (
  project_id   TEXT NOT NULL,
  asset_id     TEXT NOT NULL,
  revision     INTEGER NOT NULL,                  -- 1, 2, 3 … per document
  format       TEXT NOT NULL,                     -- the envelope "type"
  content_hash TEXT NOT NULL,                     -- "sha256-<hex>" of the canonical MessagePack (§12)
  text         TEXT,                              -- canonical JSON; NULL = deleted at this revision
  author_id    TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (project_id, asset_id, revision)
);
```

### 8.4 Repositories (internal, `Storage/`)

One class per aggregate: `AccountRepository`, `RefreshTokenRepository` (sessions and tokens),
`AccountSettingsRepository`, `ProjectMemberRepository`, `AssetRepository`, `DocumentRepository`.
Methods are `async`, take a `CancellationToken`, return records (no `SqliteDataReader` escapes),
and use `$name` parameters only (S1). Multi-statement changes (refresh rotation, revision append,
guest upgrade) run in one transaction. No repository caches rows.

### 8.5 QA-09 database fixtures

`server/tests/ToyArtEngine.Server.Tests/Fixtures/Database/after-NNNN.sql`: one SQL script per
migration level holding the schema **as it was after migration NNNN** plus representative rows
(two Accounts, a guest, sessions and tokens, settings, a member, an asset row, three document
revisions). M06 ships `after-0000.sql` (empty file: a new database) and `after-0001.sql`. The test
builds a database from each script, runs the migrator, and asserts (a) the resulting
`sqlite_master` schema equals that of a fresh database, (b) every fixture row is still readable
through the repositories. Every future migration adds its `after-NNNN.sql` in the same change (a
test fails when the newest migration has no fixture). The TS half of QA-09 (§16.2) checks
document fixtures per format version.

---

## 9. Accounts and auth (SRV-08, SRV-09, SEC-01, SEC-02, SEC-06)

### 9.1 Accounts

- **Account id:** UUIDv7, lower-case text (`Guid.CreateVersion7().ToString("D")`).
- **Username:** lower-cased on input, `^[a-z0-9][a-z0-9._-]{2,31}$`, unique; invalid → 422
  **TAE8605**, taken → 409 **TAE8604**. Guests have none.
- **Display name:** trimmed, 1–32 characters, no control characters (422 TAE8605 with path
  `displayName`); guests default to `Guest-<4 characters of [A-Z2-9]>`.
- **Roles:** `player` (every Account), `editor`, `admin` (global). `last_seen_at` updates on every
  sign-in and refresh (not per request).
- **Guest → registered upgrade** keeps the Account id and everything attached to it (settings,
  memberships, assets authored); it sets username and password hash and returns new tokens.

### 9.2 Passwords (SEC-02, S3)

- PBKDF2-HMAC-SHA256 (`Rfc2898DeriveBytes.Pbkdf2`), `AuthOptions.PasswordIterations` (≥ 600,000),
  16-byte random salt, 32-byte key, stored as
  `pbkdf2-sha256$<iterations>$<salt base64>$<key base64>`; verification uses
  `CryptographicOperations.FixedTimeEquals`. A stored hash with fewer iterations than configured
  is rehashed after a successful sign-in.
- Policy (`PasswordPolicy`): length `PasswordMinLength` (10)…128 characters (UTF-16 code units
  after NFC is **not** applied: passwords are compared byte-exact as UTF-8); not equal to the
  username, case-insensitively; not in the optional breached-password list. Every failing rule is
  one problem of 422 **TAE8603**.
- Breached passwords: an optional DI service; none is registered by default (the list is the
  Game's choice):

```csharp
namespace ToyArtEngine.Server.Auth;
public interface IBreachedPasswordCheck
{
    /// <summary>True when the password is known from a breach and must not be used.</summary>
    ValueTask<bool> IsBreachedAsync(string password, CancellationToken cancellationToken);
}
```

### 9.3 Sign-in methods (`IAuthProvider`)

```csharp
namespace ToyArtEngine.Server.Auth;

/// <summary>A way to sign in (built in: "password"). OAuth providers plug in here later.</summary>
public interface IAuthProvider
{
    /// <summary>Lower-case name, ^[a-z][a-z0-9-]{0,31}$; the "provider" field of POST /api/auth/login.</summary>
    string Name { get; }
    ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken);
}

/// <param name="Body">The JSON body of the login request.</param>
/// <param name="Links">Find or create the Account linked to an external identity.</param>
public sealed record AuthProviderRequest(JsonElement Body, IPAddress? RemoteAddress, IAccountLinks Links);

public sealed record AuthProviderResult(string? AccountId, string? ErrorCode)
{
    public static AuthProviderResult Success(string accountId) => new(accountId, null);
    public static AuthProviderResult Failure(string errorCode) => new(null, errorCode);
}

public interface IAccountLinks
{
    /// <summary>The Account linked to (provider, externalId); creates a registered Account without password when none is.</summary>
    ValueTask<string> FindOrCreateAsync(string provider, string externalId, string displayName, CancellationToken cancellationToken);
}
```

The engine issues tokens for every `Success`, so providers never see tokens. Duplicate provider
names throw at startup (TAE8503). The built-in `PasswordAuthProvider` reads
`{ "username", "password" }`, applies the login throttle (§9.5) and returns `TAE8601` for any
wrong username or password (same answer, same work: an unknown username verifies against a fixed
dummy hash, so timing does not reveal which part was wrong).

Implementation note (stream C): an Account created through `IAccountLinks` gets a generated
username `<provider (at most 20 chars)>.<8 hex>`, for example `fake.3f9a0c1d`: a NULL username
marks a guest (§8.3) and these Accounts are registered. No password is stored, so nobody can sign
in to them with a password.

Implementation note (stream C): an `IAuthProvider` returns only an error code, so the login endpoint
takes `Retry-After` for TAE8602 from an internal `PasswordAuthProvider.SignInWithDetailsAsync` for
the built-in provider; a custom provider that returns TAE8602 gets `Retry-After: 1`.

### 9.4 Tokens (SEC-01, ADR 0057)

**Access token** (`AccessTokens`): `tae1.<payload>.<mac>` where `payload` is base64url (no padding)
of the UTF-8 JSON `{"v":1,"sub":"<account id>","sid":"<session id>","roles":["player"],"iat":<unix s>,"exp":<unix s>}`
and `mac` is base64url of HMAC-SHA256(signing key, ASCII `"tae1." + payload`). Lifetime
`AccessTokenLifetime` (15 min). Validation (`ToyArtAuthenticationHandler`, scheme `"ToyArt"`,
`Authorization: Bearer …` only): three parts, `tae1` prefix, MAC equal under the current or the
previous key (fixed-time compare), `v == 1`, `exp` > now − 30 s, and the session row not revoked
(one indexed SQLite lookup per authenticated request, so sign-out revokes at once). Failure → 401
**TAE8606** with `WWW-Authenticate: Bearer`. Claims: `NameIdentifier` = sub, `sid`, one `Role`
claim per role. Role changes reach the token at the next refresh (≤ 15 min).

**Refresh token** (`RefreshTokens`): 32 random bytes, base64url, sent only as the cookie
`toyart_refresh` (`HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=<RefreshTokenLifetime>`,
`Secure` on HTTPS and always outside Development). Stored as SHA-256 hex in `refresh_tokens` with
its session. **Rotation:** a valid, unused, unexpired token is marked `used_at` and a new token of
the same session is issued (one transaction). **Reuse detection:** presenting an already-used
token revokes the whole session (`sessions.revoked_at`) and answers 401 **TAE8608** (metric
`toyart.auth.refreshes{result=reused}`). Unknown, expired or revoked → 401 TAE8608 and the cookie
is cleared.

**CSRF:** `refresh` and `logout` require the header `X-ToyArt-Csrf: 1` (403 **TAE8613** without
it). The server sends no CORS headers (S7), so other sites cannot add it.

Implementation note (integration): signing keys come from `SigningKeyResolver` (§3 note); the
authentication handler looks up the Session on every request, so sign-out takes effect at once.

### 9.5 Login throttling (SEC-02)

Per Account: each failed password sign-in increments `failed_logins`; at `LockoutThreshold`
(5) and every further failure, `locked_until = now + min(LockoutBase · 2^(failures − threshold),
LockoutMax)` (30 s, 60 s, 120 s … 15 min). While locked, sign-in answers 429 **TAE8602** with
`Retry-After` without checking the password (no oracle). A successful sign-in resets the counter.
Per IP the `toyart-auth` rate limit (§6.2) applies on top.

Implementation note (integration): a failure increments `failed_logins` in one SQL statement
(`UPDATE … SET failed_logins = failed_logins + 1 … RETURNING`) and stores the lockout end only while
the counter still has that value, so concurrent wrong passwords each count and a later, longer
lockout is never overwritten by a shorter one (`LoginThrottleTests.ConcurrentFailuresEachCount`).

### 9.6 Authorization (SEC-06)

```csharp
namespace ToyArtEngine.Server.Auth;
/// <summary>Authorization policy names for RequireAuthorization.</summary>
public static class ToyArtPolicies
{
    /// <summary>Any signed-in Account (guests included).</summary>
    public const string Player = "toyart:player";
    /// <summary>May read the Project (documents, assets): admin, editor, a project member, or Development editors.</summary>
    public const string ProjectViewer = "toyart:project-viewer";
    /// <summary>May write the Project: admin, global editor, project member with role editor, or Development editors (S10).</summary>
    public const string ProjectEditor = "toyart:project-editor";
    /// <summary>Global admin role.</summary>
    public const string Admin = "toyart:admin";
}
```

Project policies resolve the `{projectId}` route value; a different id than
`ToyArt:Project:Id` is 404 **TAE8809**. Missing permission is 403 **TAE8607**; no token is 401
TAE8606. Usernames listed in `Auth.Admins` gain `admin` (stored) when they sign in.

### 9.7 HTTP API (auth and accounts)

Bodies are JSON; `SessionResponse` = `{ "accessToken": string, "expiresIn": number (s), "account": AccountDto }`;
`AccountDto` = `{ "id", "displayName", "username": string|null, "guest": bool, "roles": string[], "createdAt", "lastSeenAt" }`.

| Method and route                                             | Policy                                           | Body → answer                                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/guest`                                       | anonymous (auth limit)                           | `{ displayName? }` → 201 `SessionResponse` + refresh cookie                                                                       |
| `POST /api/auth/register`                                    | anonymous (auth limit)                           | `{ username, password, displayName? }` → 201 `SessionResponse` + cookie; 409 TAE8604, 422 TAE8603/TAE8605                         |
| `POST /api/auth/login`                                       | anonymous (auth limit)                           | `{ provider? = "password", … }` → 200 `SessionResponse` + cookie; 401 TAE8601, 429 TAE8602, 404 TAE8611 (no provider)             |
| `POST /api/auth/refresh`                                     | anonymous (auth limit, cookie + `X-ToyArt-Csrf`) | → 200 `SessionResponse` + rotated cookie; 401 TAE8608; 204 without a cookie (note)                                                |
| `POST /api/auth/logout`                                      | anonymous (cookie + `X-ToyArt-Csrf`)             | → 204, session revoked, cookie cleared (also 204 without a cookie)                                                                |
| `POST /api/auth/upgrade`                                     | `Player` (guest only)                            | `{ username, password, displayName? }` → 200 `SessionResponse` + cookie; 409 TAE8609 when not a guest                             |
| `GET /api/account`                                           | `Player`                                         | → 200 `AccountDto`                                                                                                                |
| `PATCH /api/account`                                         | `Player`                                         | `{ displayName }` → 200 `AccountDto`                                                                                              |
| `GET /api/account/settings`                                  | `Player`                                         | → 200 the stored settings document (JSON) for this server's Project, or 204 when none                                             |
| `PUT /api/account/settings`                                  | `Player`                                         | the settings document → 204; 422 **TAE8610** (not an object, `type` ≠ `"settings"`, bad `formatVersion`, > 16 KiB, normalization) |
| `PUT /api/admin/accounts/{accountId}/roles`                  | `Admin`                                          | `{ roles: string[] }` (subset of editor, admin; player implied) → 200 `AccountDto`; 404 TAE8612                                   |
| `PUT /api/admin/projects/{projectId}/members/{accountId}`    | `Admin`                                          | `{ role: "editor" \| "viewer" }` → 204                                                                                            |
| `DELETE /api/admin/projects/{projectId}/members/{accountId}` | `Admin`                                          | → 204                                                                                                                             |

The server stores the settings document as canonical JSON (§12) and never interprets its units:
validation of its body stays in `@toyart/engine` (ADR 0053), which also migrates older versions.

Implementation note (stream C, integration): `PUT /api/account/settings` checks the body with
`DocumentNormalizer` (16 KiB, the M04 normalization: unsafe integers, lone surrogates, banned keys,
depth and count limits) plus the envelope (`type` `"settings"`, integer `formatVersion` ≥ 1) and
stores `CanonicalJson.Format` of it. Stream C stored the text as sent because the Documents code
was stream D's; the integration wired it in.

Implementation note (stream C): status codes the table leaves open: an invalid role in
`PUT /api/admin/accounts/{id}/roles` (anything but editor/admin/player) and an invalid member role
answer 422 TAE8605 with path `roles` or `role`. A missing or malformed JSON body (or one over
64 KiB) is read as an empty body, so each route answers its own validation problem (TAE8605 for
register, TAE8601 for login) instead of a framework 400. Session answers carry
`Cache-Control: no-store`. Upgrade revokes the guest's current Session and starts a new one (new
cookie and access token, same Account id), so the guest's old access token stops working at once;
register and upgrade without `displayName` default it to the username.

Implementation note (integration): `POST /api/auth/refresh` without any `toyart_refresh` cookie
answers **204** (no session to restore, `Cache-Control: no-store`) instead of 401 TAE8608. Every
browser Game restores its session in `start()`, and browsers log every 4xx answer as a console
error, so an anonymous page load would otherwise always log one; a presented token that is
unknown, expired, revoked or reused is still 401 TAE8608. `@toyart/net` and the fake server treat
204 as "no session" (§13.1).

---

## 10. Projects: documents and revisions (SRV-14, SRV-31)

### 10.1 Model

One server hosts one Project (`ToyArt:Project:Id`). A **project document** is any Data Document
that is an Asset (M04 ADR 0042/0045) whose Asset ID prefix is `level.`, `prefab.`, `anim.` or
`data.`; other prefixes are 422 **TAE8808**. A document is addressed by its Asset ID; a
**revision** is an opaque token (clients compare it, never parse it):

| Store                          | Revision token                         | History                  |
| ------------------------------ | -------------------------------------- | ------------------------ |
| Files mode                     | `sha256-<hex>` of the file bytes       | none (`"source": "git"`) |
| Database mode, base file only  | `sha256-<hex>` of the base file bytes  | none                     |
| Database mode, stored revision | `r<n>` (`document_revisions.revision`) | every stored revision    |

```csharp
namespace ToyArtEngine.Server.Projects;
internal interface IDocumentStore   // FileDocumentStore, DatabaseDocumentStore
{
    ValueTask<IReadOnlyList<DocumentSummary>> ListAsync(string? prefix, CancellationToken cancellationToken);
    ValueTask<StoredDocument?> GetAsync(string assetId, CancellationToken cancellationToken);
    /// <summary>Writes canonical text when expectedRevision matches (null = must not exist); else a conflict.</summary>
    ValueTask<SaveResult> SaveAsync(string assetId, CanonicalDocument document, string? expectedRevision, string authorId, CancellationToken cancellationToken);
    ValueTask<SaveResult> DeleteAsync(string assetId, string expectedRevision, string authorId, CancellationToken cancellationToken);
    ValueTask<IReadOnlyList<RevisionInfo>> HistoryAsync(string assetId, CancellationToken cancellationToken);
}
```

Implementation note (stream D): `IDocumentStore` has two internal members beyond the interface
above: `Mode` (`"files"`/`"database"`, the `toyart.documents.saved` tag) and `HistorySource`
(`"git"`/`"database"`, the history answer's `source`).

### 10.2 Files mode (Development default, SRV-31)

- **Index:** the store scans `ContentRoot` for `*.json` files (excluding `imported/`, `schemas/`,
  `node_modules/`, `assets.manifest.json` and `*.asset.json`), reads each file's `"id"` when the
  file is a JSON object with `type` and `formatVersion`, and maps id → path; it rescans a path on
  demand when its id is not found or the file changed (no watcher). Two files with one id is
  **TAE8810** (500, logged with both paths).
- **New documents** go to `levels/<name>.level.json`, `prefabs/<name>.prefab.json`,
  `anim/<name>.animgraph.json` or `data/<name>.json` (the name is the Asset ID without its
  prefix), relative to `ContentRoot`.
- **Writes** are atomic (write `<file>.tmp-<random>`, flush, rename over) and contain the canonical
  JSON of §12 with a trailing newline, so `deno task assets:check` accepts them. Vite's content
  plugin (M04) sees the file change and sends `toyart:content-changed`, so a running sandbox
  reloads the document in place (the Development half of AST-09 "server-side edits").
- **Deletes** remove the file. Files are never written outside `ContentRoot` (resolved path check).

Implementation note (stream D): files-mode history answers `{ source: "git", revisions: [] }`; a
missing document's history is 404 TAE8807. A new document whose target path is already taken by
another file (with no id or another id) is a 409 TAE8805 conflict naming that file's revision; the
file is never overwritten.

### 10.3 Database mode (Production default)

Reads return the newest `document_revisions` row (404 when its `text` is NULL), else the base file
from `ContentRoot` when configured (read-only), else 404 **TAE8807**. Saves append revision
`n + 1` with the canonical text and its content hash (§12) in one transaction; deletes append a
revision with NULL text. Saving an unchanged document (same content hash) appends nothing and
returns the current revision.

Implementation note (stream D): in database mode a base-only document returns an empty history.
Deletion Revisions store the content hash of no bytes (`DatabaseDocumentStore.DeletedContentHash`)
because `content_hash` is NOT NULL.

### 10.4 Validation (S5)

Before any store sees it, a body must: parse as JSON (≤ `DocumentLimits.MaxBytes`, default
4 MiB, mirroring `DEFAULT_DOCUMENT_LIMITS` in `@toyart/assets`), be an object with string `type`,
integer `formatVersion` ≥ 1 and `"id"` equal to the route's Asset ID, and pass the normalization
rules of M04 §3 (no unsafe integers, no lone surrogates, no `__proto__`/`constructor`/`prototype`
keys, depth and count limits). Every failure is one problem of 422 **TAE8806**. Component bodies
are not validated here (§0).

Implementation note (stream D): `DocumentLimits.MaxBytes` is 8 MiB, not 4 MiB: the server mirrors
`DEFAULT_DOCUMENT_LIMITS` of `@toyart/assets` (`maxBytes: 8 * 1024 * 1024`), so it accepts every
document a client can load. `type` must be a non-empty string. `NormalizationResult` carries a
third field, `Partial` (the root object minus rejected values), so one TAE8806 answer lists the
envelope problems together with the normalization problems.

### 10.5 HTTP API (projects)

| Method and route                                            | Policy          | Answer                                                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/projects/{projectId}/documents?prefix=level.`     | `ProjectViewer` | 200 `{ "documents": [{ "id", "type", "revision", "source": "files" \| "database" \| "base" }] }` sorted by id                                                                                          |
| `GET /api/projects/{projectId}/documents/{assetId}`         | `ProjectViewer` | 200 canonical JSON, `ETag: "<revision>"`, `Cache-Control: no-cache`; 404 TAE8807                                                                                                                       |
| `PUT /api/projects/{projectId}/documents/{assetId}`         | `ProjectEditor` | create: `If-None-Match: *`; update: `If-Match: "<revision>"`; neither → 428 **TAE8813**. → 201/200 `{ "id", "revision" }` + `ETag`; stale → 409 **TAE8805** with `{ "currentRevision" }` in `problems` |
| `DELETE /api/projects/{projectId}/documents/{assetId}`      | `ProjectEditor` | `If-Match` required → 204; stale → 409 TAE8805                                                                                                                                                         |
| `GET /api/projects/{projectId}/documents/{assetId}/history` | `ProjectViewer` | 200 `{ "source": "git" \| "database", "revisions": [{ "revision", "authorId", "createdAt", "contentHash", "deleted" }] }` newest first                                                                 |

Implementation note (stream D): an `If-Match` on a document that does not exist is 404 TAE8807,
not 409. The routes check `{projectId}` themselves (404 TAE8809) as well as the auth handler, so
the check holds whatever policy a route carries.

---

## 11. Assets: uploads, validation, blobs (SRV-13, SEC-05)

### 11.1 HTTP API

| Method and route                                    | Policy                           | Answer                                                                                                                                                                                         |
| --------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/projects/{projectId}/assets`             | `ProjectEditor`, `toyart-upload` | raw body; headers `X-ToyArt-File-Name` (required), `X-ToyArt-Asset-Id` (optional) → 201 `AssetDto`; 413 TAE8801, 415 TAE8802, 422 TAE8803/TAE8804/TAE8808/TAE8814, 409 **TAE8812** (id exists) |
| `GET /api/projects/{projectId}/assets`              | `ProjectViewer`                  | 200 `{ "assets": AssetDto[] }` sorted by id                                                                                                                                                    |
| `GET /api/projects/{projectId}/assets/{assetId}`    | `ProjectViewer`                  | 200 bytes, the stored media type, `ETag: "sha256-<hex>"`, `Cache-Control: private, no-cache`, `Content-Disposition: attachment; filename="<file name>"`                                        |
| `GET /api/projects/{projectId}/blobs/sha256-{hex}`  | `ProjectViewer`                  | 200 bytes, `Cache-Control: private, max-age=31536000, immutable` (content-addressed)                                                                                                           |
| `DELETE /api/projects/{projectId}/assets/{assetId}` | `ProjectEditor`                  | 204; the blob file is deleted when no other row references its hash                                                                                                                            |

`AssetDto` = `{ "id", "kind": "texture" | "mesh", "mediaType", "fileName", "sha256", "size", "width"?, "height"?, "createdAt" }`.

- **File name:** lower-cased, `^[a-z0-9][a-z0-9._-]{0,99}\.(png|jpg|jpeg|webp|ktx2|glb|gltf)$`;
  otherwise 422 **TAE8814**.
- **Asset ID:** `X-ToyArt-Asset-Id` when given (must have the prefix of the sniffed kind:
  `texture.` or `mesh.`, kebab name, M04 rules; else 422 TAE8808), otherwise derived like the M04
  importer: kind prefix + the file stem in kebab case (`Wood_Crate.png` is rejected by the name
  rule; `wood-crate.png` → `texture.wood-crate`).

Implementation note (stream D): the blob route answers 404 TAE8811 for unknown or malformed hashes
and serves the media type of the first Asset row with that hash in this Project
(`AssetRepository` gained no hash lookup).

### 11.2 Validation order (S5)

1. `Content-Length` above `Uploads.MaxBytes` → 413 **TAE8801** before reading. The body is
   streamed to `<DataRoot>/tmp/<random>` while counting; exceeding the limit mid-stream (chunked
   bodies) aborts, deletes the file and answers 413 TAE8801. Kestrel's `MaxRequestBodySize` for
   this endpoint is `MaxBytes + 1`.
2. **Sniffing** (`FormatSniffer`, first 64 bytes): PNG `89 50 4E 47 0D 0A 1A 0A`; JPEG `FF D8 FF`;
   WebP `RIFF????WEBP`; KTX2 `AB 4B 54 58 20 32 30 BB 0D 0A 1A 0A`; GLB `glTF` + uint32 version 2;
   glTF JSON (optional UTF-8 BOM and whitespace, then `{`, and the whole body parses as JSON with
   `asset.version` starting with `"2."`). Anything else — executables (`MZ`, ELF `7F 45 4C 46`,
   Mach-O, `#!`), archives, PDF, HTML, SVG and other XML, audio, unknown — is 415 **TAE8802**
   naming what was detected. The file name extension must belong to the sniffed format (a renamed
   executable fails at sniffing, a `.png` that is a JPEG fails here), also TAE8802.
3. **Images** (`ImageHeaders`): width and height from PNG `IHDR`, the first JPEG `SOFn` marker,
   WebP `VP8`/`VP8L`/`VP8X`, the KTX2 header; zero or above `MaxImageDimension` (8192) on either
   side → 422 **TAE8803**. Headers that cannot be parsed are TAE8803 too.
4. **glTF** (`GltfValidator`): GLB header length equals the body length, the first chunk is JSON
   and parses, an optional second chunk is BIN; `asset.version` `2.x`; every `buffer.uri` and
   `image.uri` is absent (GLB) or a `data:` URI (no external, relative or absolute references);
   every bufferView lies inside its buffer and every accessor inside its bufferView; at most
   65,536 entries per top-level array. Any violation is one problem of 422 **TAE8804**.
5. SHA-256 of the bytes; the temp file moves to `<DataRoot>/blobs/<hex[0..2]>/<hex>` (kept if it
   exists); the `assets` row is written. Metric `toyart.uploads.bytes`.

A rejection deletes the temp file and increments `toyart.uploads.rejected{code}`.

Implementation note (stream D): upload file names are not lower-cased; they must already be lower
case (`Wood_Crate.png` breaks the name rule, TAE8814). An `X-ToyArt-Asset-Id` that is not a valid
Asset ID is TAE8808 before the body is read; its prefix is checked against the sniffed kind after
validation. Validation reads headers only: a PNG or JPEG with a valid header and arbitrary
trailing bytes is accepted; pixel data is never decoded.

Implementation note (review fixes): Kestrel's `MaxRequestBodySize` for uploads and document `PUT`s
is the endpoint's limit plus 1 MiB, not `MaxBytes + 1`. Kestrel counts chunked bodies including
what its body pump reads ahead, so with `+ 1` it rejected a chunked body itself (an unhandled
`BadHttpRequestException`, 500 TAE8504) before the endpoint's own counter ran. The endpoint still
counts the bytes and rejects at `MaxBytes + 1`; a `BadHttpRequestException` with status 413 from a
body read is answered like the endpoint's own limit (413 TAE8801 for uploads, 422 TAE8806 for
documents). Blobs are shared by every row with the same hash, so step 5 (blob commit through the
row insert) and a delete's reference check through the blob delete hold a per-hash lock in
`BlobStore`; a delete can no longer remove the blob a concurrent upload of the same bytes is about
to reference.

### 11.3 Files mode (SRV-31)

In files mode a stored upload is also written to `<ContentRoot>/source/uploads/<file name>` plus
its **Asset Sidecar** `<file name>.asset.json` (`assetSidecar` v1 written as canonical JSON with
the Asset ID; exact fields from `@toyart/assets`), so `deno task assets:import` imports it like any
artist file and it lands in git. An existing file of that name with other bytes is 409 TAE8812.
Delete removes both files. The server-generated manifest part of SRV-13 (AST-02 "generated by the
server") is deferred to M08, which is the first consumer of uploaded Assets at runtime (§18).

Implementation note (stream D): in files mode a sidecar that names another Asset ID also blocks an
upload (409 TAE8812), not only a source file with other bytes; an existing source with identical
bytes is adopted.

---

## 12. Canonical documents in C# (M04 R1–R3 vectors)

`ToyArtEngine.Server.Documents` (internal):

- `DocumentNormalizer.Normalize(JsonElement, DocumentLimits) → NormalizedDocument | problems`:
  the M04 §3 normalization (unsafe integers, lone surrogates, banned keys, depth/size/count
  limits). JSON input cannot hold non-finite numbers; `-0` becomes `0` (authored purpose).
- `CanonicalJson.Format(NormalizedDocument) → string`: byte-identical to `formatDocument` in
  `@toyart/assets`: key order by `compareDocumentKeys` (head keys `$schema`, `type`,
  `formatVersion`, `id`, `$prefab`, `$add`; `$overrides` last; the rest by UTF-16 code unit,
  i.e. `string.CompareOrdinal`), two-space indentation, `JSON.stringify` string escaping (only
  `"`, `\`, and U+0000–U+001F, as `\b \f \n \r \t` or `\u00xx` lower-case hex), JavaScript
  `Number.prototype.toString` number text (shortest round trip; exponent form `1e+21`, `1e-7`
  below 1e-6 and from 1e21), and a final newline.
- `CanonicalMessagePack.Encode(NormalizedDocument) → byte[]`: the M04 R2 encoding (smallest
  integer form for safe integers, float64 otherwise, smallest str/array/map headers, keys in
  canonical order). `contentHash = "sha256-" + hex(SHA-256(bytes))`.

Vectors: `schemas/fixtures/document-binary.json` (existing; C# must reproduce every byte string
and hash) and the new **`schemas/fixtures/canonical-json.json`**
(`{ "cases": [{ "name", "input": <JSON value>, "text": "<expected canonical text>" }] }`, at least:
key order with head keys and `$overrides`, non-BMP vs BMP keys, escapes, `1e21`, `1e-7`,
`0.1`, `-0`, `2^53-1`, `1e7+0.1`, empty containers, nested arrays). A TS test
(`packages/assets/src/documents/canonical_json_vectors_test.ts`) asserts every case equals
`formatDocument(input)` so the fixture cannot drift; `Documents/CanonicalDocumentTests.cs` reads
both fixtures (linked like `chunk-keys.json`).

Implementation note (stream D): `schemas/fixtures/canonical-json.json` cannot hold an accepted
`1e21` case: every number from 2^53 up is an unsafe integer, so `formatDocument` throws TAE7208
and canonical output never contains exponent notation for large numbers. Rejected cases carry
`{ name, note, inputText, error }` (the input as JSON text, because `binary_document_test` D1
encodes every JSON file under `schemas/`); accepted cases carry `{ name, note, input, text }`.
`JavaScriptNumberFormat` still writes `1e+21` and is unit-tested for it.

Implementation note (stream D): `CanonicalMessagePack` sorts map keys by plain UTF-16 code units
(`string.CompareOrdinal`), not `compareDocumentKeys`: that is what `encodeDocumentBinary` does
(msgpack `sortKeys`), and the `document-binary.json` vectors require it (`formatVersion` before
`type`). "Keys in canonical order" above means that order for the binary form.

---

## 13. The client: `@toyart/net` and engine wiring (A11Y-11, CORE-18 mirror)

### 13.1 `@toyart/net` (imports only `@toyart/core`)

```ts
/** An Account as the server describes it (AccountDto, §9.7). */
export interface AccountInfo {
  readonly id: string;
  readonly displayName: string;
  readonly username: string | null;
  readonly guest: boolean;
  readonly roles: readonly string[];
  readonly createdAt: string;
  readonly lastSeenAt: string;
}

export interface NetClientOptions {
  /** Server origin. Default: the page origin (`location.origin`); required where there is none (TAE8006). */
  readonly serverUrl?: string;
  /** Injected fetch (tests, headless). Default: globalThis.fetch. */
  readonly fetch?: typeof fetch;
}

export interface NetResponse<T> {
  readonly status: number;
  readonly body: T | null;
  readonly headers: Headers;
}

export interface NetHttp {
  /**
   * Sends a request to `serverUrl + path` with `Authorization: Bearer <access token>` when signed
   * in. A 401 TAE8606 triggers one refresh and one retry. Proactively refreshes when the token
   * expires within 60 s. Problem answers throw TAE8002 (details: status, code, title, problems);
   * network failures and non-JSON answers from a non-server origin throw TAE8001.
   */
  request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options?: {
      readonly json?: unknown;
      readonly body?: BodyInit;
      readonly headers?: Readonly<Record<string, string>>;
      readonly signal?: AbortSignal;
      readonly keepalive?: boolean;
    },
  ): Promise<NetResponse<T>>;
}

export interface NetAuth {
  /** The signed-in Account, or null. */
  readonly account: AccountInfo | null;
  /** Increments on every sign-in, sign-out and account change. */
  readonly version: number;
  /** Uses the refresh cookie (POST /api/auth/refresh); null when there is no session. Never throws for "no session". */
  restore(options?: { readonly signal?: AbortSignal }): Promise<AccountInfo | null>;
  guest(options?: { readonly displayName?: string }): Promise<AccountInfo>;
  register(
    credentials: {
      readonly username: string;
      readonly password: string;
      readonly displayName?: string;
    },
  ): Promise<AccountInfo>;
  login(
    credentials: { readonly username: string; readonly password: string },
  ): Promise<AccountInfo>;
  /** Turns the signed-in guest into a registered Account, keeping its id and data. */
  upgrade(
    credentials: {
      readonly username: string;
      readonly password: string;
      readonly displayName?: string;
    },
  ): Promise<AccountInfo>;
  /** Revokes the session on the server and forgets the access token; resolves even when offline. */
  logout(): Promise<void>;
  onChange(listener: (account: AccountInfo | null) => void): () => void;
}

export interface AccountSettingsApi {
  /** The Account's settings document text for this server's Project, or null (204). TAE8003 when signed out. */
  get(options?: { readonly signal?: AbortSignal }): Promise<string | null>;
  /** Stores canonical settings text. `keepalive` for pagehide. TAE8003 when signed out. */
  put(text: string, options?: { readonly keepalive?: boolean }): Promise<void>;
}

export interface NetClient {
  readonly serverUrl: string;
  readonly auth: NetAuth;
  readonly http: NetHttp;
  readonly accountSettings: AccountSettingsApi;
  /** Stops timers and listeners; does not sign out. */
  dispose(): void;
}

export function createNetClient(options?: NetClientOptions): NetClient;
export { netErrors } from "./src/net_errors.ts";
// unchanged: netInfo and the generated protocol re-export
```

Rules: the access token lives only in the closure of `createNetClient` (never in storage, never
in a URL, S2); `refresh` and `logout` send `credentials: "same-origin"` (or `"include"` when
`serverUrl` is another origin, which M06 does not support for cookies; documented) and the
`X-ToyArt-Csrf: 1` header; concurrent requests share one in-flight refresh. A refresh that fails
with TAE8608 signs out locally and logs **TAE8005** (warn). `fake_server.ts` implements the routes
of §9.7 (guest, register, login, refresh with rotation, logout, upgrade, account settings) in
memory for tests, including problem bodies.

Implementation note (stream E): `AccountSettingsApi.get()` returns `JSON.stringify` of the parsed
body, not the raw response text; the server stores canonical JSON and `adopt` parses it again.

Implementation note (integration): a `POST /api/auth/refresh` answered 204 (no refresh cookie,
§9.7 note) resolves `restore()` to null; when an Account was signed in it signs out locally with
the TAE8005 warning, like TAE8608.

Implementation note (review): a `keepalive` request (the `pagehide` settings upload, §13.3) skips
the proactive refresh and the 401 refresh-and-retry and is sent at once: a refresh fetch first is
cancelled by the unload, so the upload would never leave the page (and a rotation whose answer is
dropped can trip reuse detection on the next load). To keep its token valid, the session schedules
a refresh 60 s before the access token expires (none for tokens living 60 s or less); `signOut`
and `dispose` stop that timer.

### 13.2 Engine options and the `net` Resource

```ts
// createGame options (GameOptionsBase additions)
/** Game server origin (since M01, live since M06). Default: same origin. */
readonly serverUrl?: string;
readonly account?: AccountOptions;

export interface AccountOptions {
  /** Create the net client. Default: true for browser Games, false for headless Games. */
  readonly enabled?: boolean;
  /** Restore the session through the refresh cookie in start(). Default true. */
  readonly restore?: boolean;
  /** Mirror the settings document to the Account. Default true. */
  readonly syncSettings?: boolean;
  /** Longest wait in start() for restore + Account settings. Default 1500 (TUNED). */
  readonly restoreTimeoutMs?: number;
}
```

The Resource **`net`** (`game.net: NetClient | null`, null when disabled) is created in
`createGame`. Headless Games enable it only with an explicit `account: { enabled: true }` and a
`serverUrl` (tests pass the fake server's fetch through `account`-independent
`createNetClient` options; the engine accepts `net?: { fetch?: typeof fetch }` in
`HeadlessGameOptions` for that).

Implementation note (stream E): the `net` Resource is registered by the engine Plugin
(`engine_plugin.ts`: `EngineWiring.net`, created by `createGameNetClient` in
`createEngineWiring`), not by a separate Plugin, which would have changed the Plugin order that
`create_game_test` and `project_test` pin. A browser Game with neither `account.enabled` nor
`serverUrl` and no page origin (a Deno test DOM) gets `game.net = null` instead of TAE8006;
explicit requests (`account.enabled: true`, or any `serverUrl`) still throw TAE8006 for a missing
or invalid URL.

### 13.3 Session restore and the settings mirror (`engine/src/net/net_glue.ts`)

- **`game.start()`**, before the first Frame and after the start-up preload, when enabled and
  `restore`: `Promise.race([restore → (account settings get → adopt or upload), timeout])`.
  Settings from the Account are applied through the new seam
  `SettingsStoreInternal.adopt(text: string, source: "account"): boolean`, which runs the same
  read pipeline as a local load (parse, migrate, validate per unit), applies the result, marks it
  for local write-back and returns true; unusable text (parse error, newer `formatVersion`, no
  valid unit) changes nothing, logs **TAE8004** and returns false; invalid units keep their
  current local values. A timeout or TAE8001 leaves the local settings (S9); work still in flight
  after the timeout may finish later and adopt then (logged once at info).
- **Precedence at sign-in** (restore, guest, register, login, upgrade): Account copy exists →
  adopt it; none → upload the local document. Sign-out keeps the local settings.
- **Upload:** every `settings` change not caused by `adopt` schedules an upload 1,000 ms
  (TUNED, `ACCOUNT_SETTINGS_DEBOUNCE_MS`) after the last change, as canonical text
  (`formatDocument`); `pagehide` sends a pending upload with `keepalive: true`. Failures log
  TAE8001/TAE8002 once and retry on the next change.
- **Automation** (dev and automation builds, additive to `ToyArtAutomation` v1):
  `__toyart.net(): { serverUrl, account: AccountInfo | null, settingsSource: "local" | "account", appliedBeforeFirstFrame: boolean, pendingSettingsUpload: boolean } | null`
  and `__toyart.netAuth(method: "guest" | "register" | "login" | "upgrade" | "logout", args?): Promise<AccountInfo | null>`;
  `appliedBeforeFirstFrame` is true when the Account settings were adopted before Frame 1 ran.
  If M05's automation has no settings setter, `__toyart.updateSettings(patch)` is added (calls
  `settings.update`).

Implementation note (stream E): the restore starts at the top of `start()`, in parallel with the
Plugin loads and the start-up preload, not after the preload; it is awaited right before the first
Frame and `restoreTimeoutMs` counts from `start()`. The guarantee (settings applied before Frame 1,
first Frame delayed by at most `restoreTimeoutMs`) holds with less added latency. `settingsSource`
returns to `"local"` on sign-out (local values stay, no longer mirrored). `__toyart.netAuth`
rejects with TAE8001 when `game.net` is null and resolves before the sign-in's settings sync ends
(poll `__toyart.net()`).

Implementation note (integration): a page served by Vite alone (`dev:vite`, `dev:demo`,
`vite preview` in the e2e shards) has no Game server, so the restore's `POST /api/auth/refresh`
used to get a 404, which the browser logs as a console error (the e2e shards fail on those) and
the engine as TAE8001. Both apps' `vite.config.ts` add `toyartNoGameServerPlugin()` (from
`@toyart/engine/vite`), which answers only that route with 204 ("no session", what the server
answers without a cookie), in dev and preview. Signing in still needs the server (TAE8001); behind
the DevHost's Dev Proxy the server answers `/api/*` and the plugin is never reached.

### 13.4 `@toyart/engine` exports (additions)

Types `AccountInfo`, `AccountOptions`, `NetClient`, `NetAuth`, `NetHttp`, `AccountSettingsApi`,
`NetResponse`; value `createNetClient` (for tools and tests). Game code reaches everything through
`game.net`.

---

## 14. Apps, tasks and the DevHost

### 14.1 DevHost

```csharp
var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly);
var app = builder.Build();
app.MapToyArtEngine();
app.Run();

/// <summary>Entry point; public and partial so integration tests can use WebApplicationFactory.</summary>
public partial class Program;
```

`appsettings.json`: `Urls` `http://localhost:5080`, `ToyArt:Project:Id` `"sandbox"`,
`ToyArt:Storage:DatabasePath` `"toyart-dev.db"`, `DataRoot` `"toyart-dev-data"` (both
git-ignored). `appsettings.Development.json`: `Project:ContentRoot` `"../../../apps/sandbox/content"`,
`Dev:ViteCommand` `"deno"`, `Dev:ViteArguments` `["task", "dev:vite"]`,
`Dev:ViteWorkingDirectory` `"../../.."`. `.gitignore` gains `*.db`, `*.db-shm`, `*.db-wal`,
`toyart-dev-data/`.

### 14.2 Tasks (`deno.json`)

| Task           | Command                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `dev`          | `dotnet run --project server/hosts/ToyArtEngine.DevHost` (DEV-07: server + Vite + HMR; open http://localhost:5080) |
| `dev:vite`     | the former `dev` (`deno task --cwd apps/sandbox dev`, Vite only, port 5173)                                        |
| `dev:demo`     | unchanged (Vite only, port 5174; the demo moves behind a server in M07's template)                                 |
| `server:smoke` | `deno run --allow-run --allow-net --allow-read --allow-env tools/server/aot_smoke.ts <binary>` (§16.4)             |

Implementation note (stream F): `server:smoke` also passes `--allow-write`; the smoke test creates
temp working directories.

### 14.3 Sandbox

`apps/sandbox/src/ui/account_screen.ts`: an **Account** Screen reachable from the pause menu
(focus group items): status line (signed out / guest "Guest-7K2Q" / registered name), buttons
"Play as guest", "Sign in", "Create account", "Keep this guest account" (upgrade), "Sign out",
and username/password fields (text-entry targets, so typing drives no Actions). Strings in
`content/strings/en|de.strings.json` (`sandbox.account.*`). Errors from `game.net` show as toasts
with the problem title. The demo gets no account UI in M06 (its settings mirror works unchanged
when it is served by a server).

Implementation note (stream F): the Account Screen gets its `NetClient` as Screen props
(`{ net }`, read through `accountNet(world)` = `world.resource("net")`), so headless tests pass a
fake client. The pause-menu item uses the key `sandbox.account.title`, the Back button the existing
`hint.back`. The String Tables changed, so the sandbox manifest was regenerated.

Implementation note (stream G): the demo's M06 slice in `docs/demo-game.md` is narrower than first
planned: its settings mirror to the Account only when a server serves it, there is no account UI,
`dev:demo` stays Vite-only until M07 and progress on the server waits for Saves (M10).

---

## 15. Errors

C# codes are constants in `ToyArtErrorCodes` and thrown/answered through factory methods of an
internal `ServerErrors` class; TS codes are the `netErrors` catalog (`packages/net/src/net_errors.ts`,
listed in `engine/src/catalog/error_catalogs.ts`; `errors_catalog_test.ts` adds
`{ pkg: "net", prefix: /^TAE80\d\d$/ }`). Every code gets a heading and anchor in
`docs/errors.md`; a C# test (`Diagnostics/ErrorCodeDocsTests.cs`) checks every `ToyArtErrorCodes`
constant has a heading and lies in TAE85xx–89xx (the existing TAE13xx and TAE75xx constants are
exempt by name).

| Code    | Name                    | HTTP / level   | What / why / fix (short)                                                                                                                     |
| ------- | ----------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| TAE8001 | serverUnavailable       | warn           | The server could not be reached or is not a ToyArtEngine server; the Game continues with local settings. Start the server (`deno task dev`). |
| TAE8002 | requestFailed           | error          | The server answered with a problem (status, code, title in details). Read the server code's entry.                                           |
| TAE8003 | notSignedIn             | error          | The call needs a session; sign in (`game.net.auth.guest()` or `login`).                                                                      |
| TAE8004 | accountSettingsRejected | warn           | The Account's settings could not be used (parse, newer version, nothing valid); local settings kept.                                         |
| TAE8005 | sessionEnded            | warn           | The session could not be refreshed (expired, revoked or reused token); signed out locally.                                                   |
| TAE8006 | invalidServerUrl        | error          | `serverUrl` is not an absolute http(s) URL, or there is no page origin. Pass `createGame({ serverUrl })`.                                    |
| TAE8501 | missingSigningKey       | startup        | No `ToyArt:Auth:SigningKey` outside Development/Testing. Set `TOYART__AUTH__SIGNINGKEY` to `openssl rand -base64 32` output.                 |
| TAE8502 | rateLimited             | 429            | Too many requests for this policy; retry after `Retry-After` seconds.                                                                        |
| TAE8503 | invalidServerOptions    | startup        | `ToyArt` options are invalid; every problem listed with its path.                                                                            |
| TAE8504 | unhandledServerError    | 500            | An unexpected server error; logged with details on the server.                                                                               |
| TAE8505 | unknownApiRoute         | 404            | No engine or Game endpoint matches this `/api` path and method.                                                                              |
| TAE8506 | noClientFiles           | warn (startup) | No client directory and no embedded client; `/` answers 404. Run `deno task build` before publishing, or set `ToyArt:Client:Directory`.      |
| TAE8507 | viteUnreachable         | 502 / warn     | Development proxy cannot reach Vite at `Dev:ViteUrl`; start it (`deno task dev:vite`) or set `Dev:ViteCommand`.                              |
| TAE8601 | invalidCredentials      | 401            | Username or password is wrong.                                                                                                               |
| TAE8602 | accountLocked           | 429            | Too many failed sign-ins; locked until `Retry-After`.                                                                                        |
| TAE8603 | weakPassword            | 422            | The password breaks the policy (length, equals username, breached); problems listed.                                                         |
| TAE8604 | usernameTaken           | 409            | Another Account has this username.                                                                                                           |
| TAE8605 | invalidAccountField     | 422            | Username or display name breaks its rule; problems listed.                                                                                   |
| TAE8606 | notAuthenticated        | 401            | Missing, invalid, expired or revoked access token; refresh or sign in.                                                                       |
| TAE8607 | forbidden               | 403            | The Account lacks the role or Project permission; an admin grants it.                                                                        |
| TAE8608 | refreshRejected         | 401            | Unknown, expired, revoked or reused refresh token; sign in again (a reused token revokes its session).                                       |
| TAE8609 | notAGuest               | 409            | Upgrade needs a guest Account.                                                                                                               |
| TAE8610 | invalidAccountSettings  | 422            | The settings body is not a valid `settings` document envelope or exceeds 16 KiB.                                                             |
| TAE8611 | unknownAuthProvider     | 404            | No sign-in provider of that name; lists the registered names.                                                                                |
| TAE8612 | accountNotFound         | 404            | No Account with that id.                                                                                                                     |
| TAE8613 | missingCsrfHeader       | 403            | `refresh`/`logout` need `X-ToyArt-Csrf: 1`; use `@toyart/net`.                                                                               |
| TAE8701 | migrationFailed         | startup        | A migration failed and was rolled back (file and SQLite message).                                                                            |
| TAE8702 | databaseNewerThanServer | startup        | The database has migrations this server does not know; run the newer server or restore a backup.                                             |
| TAE8703 | storageUnavailable      | startup        | The database file or data folder cannot be created or opened (path and OS message).                                                          |
| TAE8801 | uploadTooLarge          | 413            | The upload exceeds `Uploads:MaxBytes` (50 MB).                                                                                               |
| TAE8802 | uploadFormatRejected    | 415            | Not an allowed format (PNG, JPEG, WebP, KTX2, GLB, glTF) or the extension does not match the content; names what was detected.               |
| TAE8803 | imageDimensionsRejected | 422            | Image sides must be 1…8192 px (`Uploads:MaxImageDimension`), or the header is unreadable.                                                    |
| TAE8804 | invalidGltf             | 422            | The glTF structure is invalid (lengths, chunks, external URIs, out-of-range views); problems listed.                                         |
| TAE8805 | revisionConflict        | 409            | The document changed since the given revision; reload and merge (`currentRevision` in problems).                                             |
| TAE8806 | invalidDocument         | 422            | Envelope, id or normalization problems; every problem listed.                                                                                |
| TAE8807 | documentNotFound        | 404            | No document with that Asset ID.                                                                                                              |
| TAE8808 | invalidAssetId          | 422            | The Asset ID breaks M04 rules or has a prefix this route does not store.                                                                     |
| TAE8809 | unknownProject          | 404            | This server hosts another Project (`ToyArt:Project:Id`).                                                                                     |
| TAE8810 | duplicateDocumentId     | 500 / error    | Two files in `content/` declare the same id; both paths logged.                                                                              |
| TAE8811 | assetNotFound           | 404            | No Asset with that id.                                                                                                                       |
| TAE8812 | assetExists             | 409            | An Asset (or upload file) with that id or name already exists; delete it first.                                                              |
| TAE8813 | preconditionRequired    | 428            | Document writes need `If-Match: "<revision>"` (update/delete) or `If-None-Match: *` (create).                                                |
| TAE8814 | invalidFileName         | 422            | `X-ToyArt-File-Name` is missing or breaks the file-name rule.                                                                                |

---

## 16. Tests and CI (QA-09, QA-10, QA-11, SRV-22)

### 16.1 Test host

`TestServer/ToyArtTestHost.cs`: a `WebApplicationFactory<Program>` subclass with environment
`Testing`, a fresh temp folder per instance (database, data root, content root for files mode),
a fixed test signing key, and helpers `CreateClient()` with cookie handling
(`HandleCookies = true`), `RegisterAsync`, `GuestAsync`, `LoginAsync`, `AuthorizedClient(token)`.
Options are overridden through `UseSetting`/in-memory configuration, never by editing
`appsettings.json`. PBKDF2 keeps 600,000 iterations in tests (S3); each test class shares one host
to bound the hashing cost.

Implementation note (stream D): the Project content endpoint tests run on `Projects/ContentTestHost`,
which adds a header test scheme (`X-Test-Account`) and redefines the Player, ProjectViewer and
ProjectEditor policies to require only an Account row, so they test the routes independently of
the sign-in flow. The real policies are tested end to end by `Projects/ProjectAuthorizationTests`
(integration: 403 TAE8607, 404 TAE8809, 401 TAE8606, viewer and editor membership).

Implementation note (integration): every TestServer request comes from one IP and a test class
shares one host, so `ToyArtTestHost` sets the four `ToyArt:RateLimits:*` limits to 100,000 by
default (`RateLimitTests` uses its own low limits), and it removes the console logger provider
(Testing writes JSON console logs, §6.3) to keep test output readable.

### 16.2 Feature and exit criteria → tests

| Feature / exit criterion                                                        | Tests                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SRV-01, SRV-28                                                                  | `Hosting/HostingExtensionsTests.cs` (slim builder, double call throws, a Game endpoint with `ToyArtPolicies.Player`, custom `IAuthProvider` and `IReadinessCheck` picked up); `Hosting/EndpointPolicyTests.cs` (S4)                                                                          |
| SRV-02, AST-15                                                                  | `Client/ClientFilesTests.cs` (embedded provider, immutable `assets/`, no-cache + 304, SPA fallback, unknown `/api` → TAE8505, path traversal rejected)                                                                                                                                       |
| SRV-03, DEV-07                                                                  | `Dev/ViteDevProxyTests.cs` (fake upstream Kestrel: HTTP round trip, hop-by-hop headers, WebSocket echo with subprotocol, 502 TAE8507); `Dev/ViteProcessTests.cs` (no start when the port answers); `server.e2e.ts` (HMR through the proxy)                                                   |
| SRV-08, SEC-01, exit "guest, register, login, refresh rotation, logout revokes" | `Auth/AuthFlowTests.cs`; `Auth/RefreshTokenTests.cs` (rotation, old token rejected, reuse revokes session, expiry); `Auth/AccessTokenTests.cs` (MAC, previous key, expiry, tampering, revoked session)                                                                                       |
| SEC-02, exit "lockout with backoff"                                             | `Auth/LoginThrottleTests.cs` (5 failures → 429 TAE8602 + Retry-After 30, doubling, reset on success, unknown user same answer); `Auth/PasswordPolicyTests.cs`; `Auth/PasswordHasherTests.cs`                                                                                                 |
| SRV-09, SEC-06                                                                  | `Accounts/AccountEndpointsTests.cs` (upgrade keeps id and settings, display name, roles, admin role changes, members, 403 TAE8607); `Auth/SecretLeakTests.cs` (S2)                                                                                                                           |
| A11Y-11, exit "settings from another browser before the first Frame"            | `packages/engine/src/net/account_settings_test.ts` (fake server: adopt before Frame 1, upload when none, debounce, keepalive, timeout and offline paths, S9); `server.e2e.ts` (two browser contexts)                                                                                         |
| SRV-10, SRV-11, SEC-12                                                          | `Storage/MigrationRunnerTests.cs` (transactions, TAE8701, TAE8702, WAL on); `Storage/SqlSafetyScanTests.cs` (S1); `Storage/MigrationHashesTests.cs`                                                                                                                                          |
| QA-09                                                                           | `Storage/DatabaseFixtureTests.cs` (§8.5); `packages/assets/src/documents/format_fixtures_test.ts` (every registered document format has a fixture for each past `formatVersion`; none today beyond v1, the test enforces it from the first bump)                                             |
| SRV-13, SEC-05, exit "PNG accepted, renamed executable and > 50 MB rejected"    | `Assets/UploadValidationTests.cs` (each format, renamed `MZ` file → 415 TAE8802, 50 MB + 1 → 413 TAE8801 by header and by chunked stream, 8193 px → TAE8803, GLB with external URI → TAE8804, SVG/HTML → TAE8802); `Assets/AssetEndpointsTests.cs` (list, download, blob caching, delete GC) |
| SRV-14, exit "stale revision → 409"                                             | `Projects/DocumentEndpointsTests.cs` (both modes: create with `If-None-Match`, update, stale → 409 TAE8805, 428 TAE8813, history, delete); `Projects/DocumentValidationTests.cs`                                                                                                             |
| SRV-31, exit "a Level saved through the API lands in `content/`"                | `Projects/FileDocumentStoreTests.cs` (writes `levels/<name>.level.json` canonical, finds existing files by id, TAE8810, never outside ContentRoot); `Assets/ContentUploadWriterTests.cs` (source + sidecar)                                                                                  |
| M04 R1–R3 vectors                                                               | `Documents/CanonicalDocumentTests.cs`; `canonical_json_vectors_test.ts`                                                                                                                                                                                                                      |
| SRV-19                                                                          | `Diagnostics/MetricsTests.cs` (`MeterListener` sees the instruments of a sign-in and an upload); `Diagnostics/LoggingTests.cs` (JSON console outside Development)                                                                                                                            |
| SRV-20, SEC-10, exit "Production without signing key fails with TAE"            | `Configuration/OptionsValidationTests.cs` (every rule, all problems in one TAE8503, env var form `TOYART__AUTH__SIGNINGKEY`, TAE8501 in Production, ephemeral key in Development/Testing); QA-11 negative smoke                                                                              |
| SRV-21, SEC-04                                                                  | `Security/RateLimitTests.cs` (each policy with small configured limits, 429 TAE8502 + Retry-After, health exempt)                                                                                                                                                                            |
| SEC-09, exit "CSP, nosniff, Referrer-Policy"                                    | `Security/SecurityHeadersTests.cs` (every response kind, CSP on HTML only, Development `ws:`); `server.e2e.ts` (no `securitypolicyviolation`); QA-11 smoke checks headers                                                                                                                    |
| SRV-30                                                                          | `Health/HealthEndpointsTests.cs` (healthz, readyz 200/503 with a failing check, no rate limit)                                                                                                                                                                                               |
| SRV-22, QA-11, exit "three RIDs, zero warnings, smoke"                          | CI `aot` job (§16.4)                                                                                                                                                                                                                                                                         |
| S7, S10                                                                         | `Hosting/SingleOriginTests.cs`, `Hosting/EnvironmentGateTests.cs`                                                                                                                                                                                                                            |

### 16.3 `server.e2e.ts` (new e2e shard `server`)

Starts the DevHost with `dotnet run -c Debug` in Development on a free port, with a temp database
and data root, `Dev:ViteUrl` pointing at a Vite dev server the test starts itself on a free port
(`Dev:ViteCommand` unset), then:

1. The sandbox loads through the server URL; the console shows Vite's "connected" message (HMR
   socket through the proxy); editing a watched content file triggers `toyart:content-changed`
   on the page (HMR works through the proxy).
2. `index.html` carries CSP, `X-Content-Type-Options` and `Referrer-Policy`; no
   `securitypolicyviolation` event fires while the sandbox runs for 3 s.
3. A11Y-11: context A signs in as a guest through `__toyart.netAuth("guest")`, upgrades to a
   registered Account, sets `accessibility.reduceMotion = true` (`__toyart.updateSettings`) and
   waits for `pendingSettingsUpload === false`; context B (fresh storage) signs in with
   `__toyart.netAuth("login", …)`, reloads, and sees `settingsSource === "account"`,
   `appliedBeforeFirstFrame === true` and reduce motion on the Overlay root at the first Frame.
4. Saving a Level document through the API (`PUT` with `If-Match`) changes the file in a temp copy
   of the content root and the running page reloads it (Development AST-09 half).

Budget: ≤ 4 min for the shard including the .NET build (the `server` shard installs .NET 11 and
Deno; `e2e_shards_test.ts` lists it).

Implementation note (stream F): the e2e does not unset `Dev:ViteCommand`: it starts Vite first and
points `Dev:ViteUrl` at it, so `ViteProcess` finds a server answering and starts nothing (§5.3). It
runs `dotnet run -c Debug --no-launch-profile` with a free `--urls` port and sets the ToyArt keys
through `TOYART__*` environment variables (ContentRoot = the temp copy, Storage = files). To make
Vite watch the temp content copy (step 4) it starts Vite in-process from the sandbox
`vite.config.ts`, replacing only its `toyart-content` plugin. `accessibility.reduceMotion` is set
to `"on"` (the M05 unit is `"system" | "on" | "off"`), and "reduce motion at the first Frame" is
sampled by an init script at the first animation frame with `__toyart.state().frame >= 1`; the
precise check is `appliedBeforeFirstFrame`.

### 16.4 CI changes (`.github/workflows/ci.yml`; every job keeps `timeout-minutes: 10`)

- **`aot` job → matrix** `{ rid: win-x64, os: windows-latest }`, `{ rid: linux-x64, os: ubuntu-latest }`,
  `{ rid: linux-arm64, os: ubuntu-24.04-arm }`: set up Deno and .NET, `deno task --cwd apps/sandbox build`,
  `dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r <rid> -o publish`
  (warnings are errors, so zero trim/AOT warnings), then `deno task server:smoke publish/<binary>`:
  - **negative:** starts the binary with `ASPNETCORE_ENVIRONMENT=Production` and no signing key;
    expects a non-zero exit within 20 s and `TAE8501` on stderr;
  - **positive:** starts it with a random `TOYART__AUTH__SIGNINGKEY`, a temp working directory
    and `ASPNETCORE_URLS=http://127.0.0.1:<free port>`; polls `/healthz` (200) and `/readyz` (200,
    `database` ready) for at most 30 s; `GET /` returns the embedded `index.html` with the three
    security headers; `POST /api/auth/guest` returns 201; stops the process.
    Uploads the published folder as artifact `devhost-<rid>` (retention 7 days).
- **e2e shard `server`** (§16.3).
- `dotnet` jobs unchanged (more tests; PBKDF2 cost bounded by shared hosts, §16.1).
- `check:bundle`: M06 measures its base on the M05 merge; budget for the eager growth of M06
  (`@toyart/net` + glue): 8,000 bytes warning, 12,000 bytes cap (TUNED).

Implementation note (stream F): `aot_smoke` passes the URL both as `ASPNETCORE_URLS` and as
`--urls`, because a `Urls` key in `appsettings.json` outranks `ASPNETCORE_URLS` and the command line
outranks both. `serve_and_test.ts` skips the build and preview when every selected file starts its
own servers (`assets.e2e.ts`, `dev_server.e2e.ts`, `server.e2e.ts`), so the `assets` shard no longer
builds either. The aot job publishes win-x64 on `windows-latest` too.

### 16.5 TS tests (beyond §16.2)

`packages/net/src/*_test.ts` (http client refresh-once, single in-flight refresh, problem parsing,
proactive refresh, TAE8001 on HTML answers, no token in any URL or storage key — scan test S2),
`packages/engine/src/net/net_glue_test.ts`, `apps/sandbox/src/ui/account_screen_test.ts`,
`tools/server/aot_smoke_test.ts` (argument parsing, port probe), layering test entry `net → core`,
`engine → net`.

---

## 17. Implementation streams; ADRs; doc updates; risks

### 17.1 Streams and file ownership

Merge order: **0 → (A, C, D, E, F, G in parallel, each in its own worktree) → integration**.
Stream 0 keeps `deno task verify` green from day 1: every public C# type and member of this
document compiles (bodies may be minimal but never throw "not implemented" on a path an existing
test runs), every TS export exists with a working default, the final `0001_init.sql`, every error
code and its `docs/errors.md` heading, and the composition in `MapToyArtEngine` that calls each
feature's `Map…` method (empty in stream 0) so later streams never edit it.

| Stream                            | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 Skeleton and storage core**   | csproj/props changes; `Hosting/ToyArtEngineHostingExtensions.cs` + `ToyArtEngineBuilder.cs` (composition, handed to A), every DTO and the JSON context, `ToyArtProblem`, `ToyArtErrorCodes` + `ServerErrors` (all codes), `ToyArtOptions` and sub-options, `Storage/SqliteDatabase.cs`, `MigrationRunner.cs`, `Migrations/0001_init.sql`, `MigrationHashes.cs`, QA-09 fixtures + `DatabaseFixtureTests.cs`, `SqlSafetyScanTests.cs`, every repository class with final method signatures (bodies filled by their owners below), `TestServer/ToyArtTestHost.cs`, DevHost `Program.cs`, removal of the old files and `HealthEndpointTests.cs` rewrite; TS: `packages/net/src/net_errors.ts`, `mod.ts` types with working stubs, engine option types, `SettingsStoreInternal.adopt` stub, catalog lists, layering entries; `docs/errors.md` headings; template renames |
| **A Hosting**                     | `Hosting/**` (after 0), `Configuration/**`, `Client/**`, `Dev/**`, `Security/**`, `Health/**`, `Diagnostics/ToyArtMetrics.cs`, `ToyArtLogCategories.cs`, DevHost csproj (embedding) and `appsettings*.json`, `.gitignore`, their tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **C Auth and accounts**           | `Auth/**`, `Accounts/**`, `AccountRepository`, `RefreshTokenRepository`, `AccountSettingsRepository`, `ProjectMemberRepository` bodies, their tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **D Projects, assets, documents** | `Projects/**`, `Assets/**`, `Documents/**`, `AssetRepository`, `DocumentRepository` bodies, `schemas/fixtures/canonical-json.json`, `canonical_json_vectors_test.ts`, `format_fixtures_test.ts`, their tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **E Client**                      | `packages/net/**` (after 0), `packages/engine/src/net/**`, `automation_net.ts`, `settings_store.ts` (`adopt`), `game_options.ts`, `create_game.ts`/`browser_game_handle.ts` (start wiring), `packages/engine/mod.ts`, net and engine README sections                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **F Apps, tasks, CI**             | `apps/sandbox/src/ui/account_screen.ts` (+ test, pause-menu item, strings), `apps/sandbox/e2e/server.e2e.ts`, `e2e_shards_test.ts`, `serve_and_test.ts` (shard wiring), root `deno.json` (tasks), `.github/workflows/ci.yml`, `tools/server/**`, `apps/sandbox/check_production_bundle.ts` (budget), `templates/**`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **G Docs**                        | `CONTEXT.md`, `docs/architecture/overview.md`, `server/src/ToyArtEngine.Server/README.md`, `server/hosts/ToyArtEngine.DevHost/README.md`, `packages/net/README.md` (after E's API is fixed by 0), `docs/demo-game.md`, `docs/roadmap/m06-server-foundations.md` (feature status table draft)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Cross-stream rule: a stream changes only its files; a needed change elsewhere goes to the
integration step with a note. ADRs 0056–0060 are written before stream 0 starts (main session).

Implementation note (stream E, stream G): stream E also touched the engine files named in the §2
note; `packages/net/README.md` was rewritten by both streams E and G (both rows claim it) and
merged at integration.

### 17.2 New ADRs (next free number 0056)

| ADR                                                                 | Decision                                                                                                                                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0056 Accounts, Players and connections are separate                 | Account = identity, credentials, roles, settings (M06); Player = participant in a running Game (M09); connection = one transport, carrying one or more Local Players (M20). Tokens name Accounts.     |
| 0057 HMAC access tokens and rotating refresh cookies                | `tae1` HMAC-SHA256 access tokens (15 min, memory only); refresh tokens in an httpOnly SameSite=Strict cookie, hashed, rotated with reuse detection; CSRF header; no JWT library.                      |
| 0058 A hand-written dev proxy that starts Vite                      | One origin in Development through a small HTTP + WebSocket proxy; the server starts Vite when nothing answers; `deno task dev` runs the server.                                                       |
| 0059 Native AOT deployment: embedded client, SQLite beside          | The built client is embedded in the executable; `e_sqlite3` ships next to it; CI publishes each RID on a native runner and smoke-tests it.                                                            |
| 0060 Project content: files in Development, revisions in Production | One document and Asset API over two stores: the Game's `content/` folder in Development (git is the history) and SQLite revisions over a read-only base in Production; canonical JSON computed in C#. |

### 17.3 Doc updates

`docs/roadmap/m06-server-foundations.md` (status, feature status table, verification record,
open issues), `docs/roadmap/README.md` (status), `docs/architecture/overview.md` (§3 server
modules, §8 dev topology with real ports 5080/5173, `engine → net`), `CONTEXT.md` (§17.4),
`AGENTS.md` (status line names M06; commands table: `deno task dev` starts the DevHost,
`dev:vite`), server and net READMEs (API, configuration keys, curl example of the Demo: guest,
upgrade, upload a texture), `docs/errors.md` (stream 0), `docs/features.md` (no status column;
unchanged).

### 17.4 New terms (`CONTEXT.md`)

**Account** (an identity on a Game server: guest or registered, with roles and settings;
_Avoid_: user, profile, player account), **Guest Account** (an Account without username and
password, kept by its refresh cookie; _Avoid_: anonymous user), **Session** (one sign-in: a
refresh-token family; _Avoid_: login), **Access Token**, **Refresh Token**, **Project Document**
(a Data Document that is an Asset of the server's Project, read and written through the Project
API; _Avoid_: file, resource), **Revision** (an opaque version token of a Project Document;
_Avoid_: version (that is `formatVersion`), etag alone), **Files Mode** / **Database Mode** (the
two Project stores), **Dev Proxy**, **Upload Validation**. Updated: **Project** ("…stored by the
server since M06: in the content folder in Development, in SQLite over the shipped content in
Production"), **Player** (link to Account; "a Player is not an Account", ADR 0056).

### 17.5 Risks carried into implementation

| Risk                                                               | Mitigation                                                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ubuntu-24.04-arm` runner unavailable for the repository           | Fall back to cross-publishing on `ubuntu-latest` with the `clang`/`aarch64` toolchain and skip only the arm64 smoke run; record in the milestone page. |
| Vite's HMR client connects to port 5173 instead of the page origin | `server.e2e.ts` step 1 fails loudly; the fix is `server.hmr.clientPort` set from an env var the DevHost passes to its Vite child.                      |
| CSP breaks a decoder or Vite dev feature                           | The e2e fails on `securitypolicyviolation`; widen the default in §6.1 with the reason in an Implementation note.                                       |
| PBKDF2 600k makes the C# test job slow                             | Shared hosts per test class; if `dotnet test` exceeds 5 min, the slowest auth tests move to their own test class run in parallel (xUnit collections).  |
| Request Delegate Generator gaps for some handler shapes            | Use plain `RequestDelegate`s with manual `ReadFromJsonAsync(context, ToyArtJsonContext.Default.X)` for those routes.                                   |
| Windows Defender or file locks on atomic rename in files mode      | Retry the rename up to 3 times over 100 ms; tests run on the Windows `dotnet` job.                                                                     |

---

## 18. Deferred to later milestones

| Item                                                                                                           | Milestone     | Seam left in M06                                                              |
| -------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| WebSockets (`/ws`), per-connection message rate limits (SRV-21/SEC-04 second half)                             | M09           | rate limiter setup, problem body, auth handler (tokens validate the same way) |
| Players, connections, several Local Players per connection                                                     | M09, M20      | ADR 0056; tokens name Accounts                                                |
| Server-generated Asset Manifest for uploads (AST-02 server half of SRV-13); runtime loading of uploaded Assets | M08           | `GET …/assets`, `…/blobs/sha256-…`, Asset Sidecars written in files mode      |
| Production change channel for server-side edits (AST-09)                                                       | M08/M09       | Development uses Vite's watcher on `content/`; `ContentChange` shape (M04)    |
| Audio and MIDI uploads                                                                                         | M14           | `FormatSniffer` table, `assets.kind` CHECK (a migration widens it)            |
| Recipes (SRV-14) and project-level Style Presets in Project storage                                            | M11, M08      | document prefix list (`data.` stores them meanwhile)                          |
| Cache Storage for repeat loads (AST-15 optional half)                                                          | M18           | immutable `assets/` URLs                                                      |
| OAuth sign-in                                                                                                  | later         | `IAuthProvider`, `IAccountLinks`, `external_logins`                           |
| Password change and reset, Account deletion, guest Account cleanup                                             | M17           | `AccountRepository`, sessions                                                 |
| Game template wired to the new hosting API end to end (`dotnet new toyart-game`)                               | M07           | renamed calls in `templates/`                                                 |
| OpenTelemetry exporter wiring                                                                                  | Game's choice | `ToyArtMetrics.MeterName`, standard logging                                   |
| Dockerfile                                                                                                     | M17           | published folder layout (binary + `e_sqlite3`)                                |
