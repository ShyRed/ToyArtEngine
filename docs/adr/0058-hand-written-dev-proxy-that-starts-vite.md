# 0058. A hand-written dev proxy that starts Vite

- Status: Accepted
- Date: 2026-11-30

## Context

SRV-03 and DEV-07 ask for one command that starts the server, Vite and hot reload, with the
browser seeing a single origin (cookies, CSP and the API work exactly as in production). Vite's
hot module replacement uses a WebSocket, so the proxy must forward upgrades. The M06 roadmap left
open whether to use YARP or write a proxy. The server library must stay AOT-compatible even
though the proxy only runs in Development.

## Decision

- **A small hand-written proxy** in `ToyArtEngine.Server` (Development only): requests no endpoint
  handles are forwarded to `ToyArt:Dev:ViteUrl` with one `HttpClient` (hop-by-hop headers dropped,
  bodies streamed), and WebSocket upgrades are bridged to a `ClientWebSocket` with the same
  subprotocol. If Vite is down the browser gets a self-refreshing "Waiting for Vite" page.
- **The server starts Vite** (`ToyArt:Dev:ViteCommand`, for the DevHost `deno task dev:vite`) when
  nothing answers on the Vite URL, forwards its output to the log and kills the process tree on
  shutdown. An already running Vite is reused.
- **`deno task dev` runs the DevHost** (`dotnet run`), so both documented entry points start the
  same thing; `deno task dev:vite` remains for Vite alone.

## Consequences

Positive:

- One origin in development and production; no CORS, no second cookie domain.
- No new dependency; the proxy is about 200 lines with in-process tests against a fake upstream.

Negative:

- `deno task dev` now needs the .NET SDK (already required by the repo toolchain).
- The proxy covers what Vite needs (HTTP and one WebSocket), not general reverse-proxy features
  (load balancing, retries); production never uses it.

## Alternatives considered

- **YARP.** Full-featured, but a large dependency with a reflection-based configuration path, for a
  Development-only feature.
- **Vite proxying `/api` to the server.** Two origins from the server's point of view, cookies set
  for Vite's port, and production behaving differently from development.
- **A Deno script starting both processes.** A third moving part; `dotnet run` alone would not
  start everything (DEV-07).
