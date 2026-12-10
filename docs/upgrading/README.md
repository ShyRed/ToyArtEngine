# Upgrading a Game to a new engine version

This folder holds one **Upgrade Page** per release with breaking changes (`X.Y.Z.md`), and this
page: the versioning policy, the steps of every upgrade and the template for new pages. The list
of changes per version is [CHANGELOG.md](../../CHANGELOG.md).

## Versioning policy

- All five packages (`ToyArtEngine.Server`, `.Protocol`, `.Client`, `.Templates`, `.Testing`)
  share one version. A Game references them at the same version, always (DIST-07).
- **Before 1.0**, a minor version (`0.2.0` after `0.1.x`) may change the public API
  incompatibly. Every such change is listed under `### Breaking` in the changelog and has an
  Upgrade Page here that says what to change. Patch versions (`0.1.1`) never break.
- **From 1.0**, versions follow [Semantic Versioning](https://semver.org/): breaking changes only
  in a major version.
- Pre-release versions (`0.2.0-preview.1`) are published to the staging feed first (ADR 0110);
  they may change again before the final version.

## Steps of every upgrade

1. **Read the changelog** from your version up to the new one, and every Upgrade Page it links.
2. **Bump the package references.** In `Server/<Game>.Server.csproj` (and `Server.Tests/`, if
   your Game has it), set every `ToyArtEngine.*` `PackageReference` to the new version. They
   always share one version: never mix two.
3. **`dotnet build`.** The build runs Client Sync, which copies the new engine into
   `client/.toyart/engine/` and updates the Managed Imports in `client/deno.json`.
4. **Apply the Upgrade Pages' changes**, then run the Game's tests: `dotnet test`, and
   `deno task check` and `deno task test` in `client/`.
5. **Data migrates by itself.** Levels, Prefabs and other Data Documents are migrated when they
   are loaded (ADR 0042); `deno task assets:import --migrate` rewrites the files on disk if you
   want them stored in the new format. The server's SQL migrations run at server start (M06
   §8.2); take a backup first (`POST /api/admin/backups`, see [docs/deploy/](../deploy/)).
6. **Critical Generator Versions stay pinned** per Open World until you upgrade them explicitly
   (ADR 0090), so a running Game World does not change its terrain or layout by itself.
7. **Deploy server and client together.** The server refuses a client of another engine version
   at the handshake (ADR 0111, TAE8978); Players with an old tab open see a message asking them to
   reload the page.

There are no codemods yet: the changes so far are found by `deno task check`. A
`deno task upgrade` command will come with the first change that needs one.

## Upgrade Pages

| Page                                       | What changes                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| [0.1.0.md](0.1.0.md)                       | The release after 0.1.0-preview.1: the M24 and M22 changes below             |
| [m24-automation.md](m24-automation.md)     | `game.automation` can be `null`; `game.loadAutomation()` loads it (M24 §5.1) |
| [m24-net-realtime.md](m24-net-realtime.md) | `createRealtimeClient` is imported from `@toyart/net/realtime` (M24 §5.2)    |
| [m22-ui-polish.md](m22-ui-polish.md)       | Token tiers, Screens v2 DOM, settings v5, Style Preset v4, workspace (M22)   |

## Template for `X.Y.Z.md`

````markdown
# Upgrading to X.Y.Z

From: the previous version (W.V.U). Changelog: [X.Y.Z](../../CHANGELOG.md).

## Breaking changes

### <What changed, in one line>

Why it changed, in one or two sentences. What to change in a Game:

Before:

```ts
// the old code
```

After:

```ts
// the new code
```

## Data migrations

What migrates by itself (document versions, SQL migrations) and anything a Game Developer must
run or check (`deno task assets:import --migrate`, a backup before the first start).

## Codemods

None, or the command that rewrites the code for you and what it does not cover.
````
