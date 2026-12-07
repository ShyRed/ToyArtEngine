# 0111. The handshake requires the same engine version on client and server

- Status: Accepted
- Date: 2026-12-07
- Amends: [0069](0069-realtime-connections-handshake-and-resume.md) (adds a check to the handshake)

## Context

DIST-07: all packages share one version, and the client and server must match at handshake.
Until now the handshake compares only `protocolVersion`. The TS client sends the engine version
`"0.0.0"`, hard-coded in `@toyart/engine`. A Game deployed as a new server keeps old browser
tabs and cached clients alive. Their protocol may be unchanged while Rule Handlers, Data
Documents, Component versions or Critical Data are not. That fails in ways that are hard to
diagnose.

## Decision

- **The TS engine knows its version.** `deno task codegen` writes `ENGINE_VERSION` into
  `packages/engine/src/engine_version.g.ts` from `VersionPrefix`. When the `ToyArtEngine.Client`
  package is packed, that file is replaced with the full package version (`$(Version)`, with the
  pre-release suffix), the way the Engine Stamp is filled into its targets.
- **The server compares exact versions** (SemVer without `+build` metadata, ordinal) after the
  protocol check. A mismatch is refused as `versionMismatch` with code TAE8978 and the new
  optional field `Refused.serverEngineVersion`. The client reports TAE8123 and shows the existing
  version Screen with both versions and a Reload button. It does not reconnect.
- **An empty `engineVersion` skips the check.** Tools and test clients that speak the protocol
  directly send none. The engine's own client always sends its version.
- `protocolVersion` stays: it guards the wire layout, and the engine version guards everything
  else. Neither check is a security boundary.

## Consequences

Positive:

- One rule that Game Developers can explain to Players: "reload to get the new version".
- A patch release of the server moves every connected tab to the matching client.

Negative:

- Every server update, even a patch, refuses old tabs until they reload.
- The packed TS differs from the repository source in one generated file.

## Alternatives considered

- **Compatible ranges (same major and minor).** Too loose before 1.0, when minor versions may
  break, and it would need a compatibility policy that does not exist yet.
- **Bumping `protocolVersion` on every release.** Mixes the wire layout with releases and breaks
  the protocol lock rules.
- **Reading the version from the server at run time (`/healthz`).** The client must know its own
  build, and `/healthz` deliberately reveals no version.
