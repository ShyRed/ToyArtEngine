# 0112. The admin surface: the admin role or an API key, an optional admin port, an audit log

- Status: Accepted
- Date: 2026-12-07

## Context

SRV-18 adds an admin API: status, metrics, Rooms and Players, kick, broadcast and backups.
SEC-14 requires that admin endpoints need the admin role and can be bound to a separate port or
disabled. SEC-16 records admin actions, role changes and Project saves. Access tokens live 15
minutes and are made for browsers, while metrics scrapers and scripts need a long-lived
credential.

## Decision

- **Every `/api/admin/*` route requires the `toyart:admin` policy.** Either an Account with the
  `admin` role or an **Admin API Key** satisfies it.
  - Keys are configured in `ToyArt:Admin:ApiKeys`: a name plus a secret of at least 32
    characters.
  - A client sends its key as `X-ToyArt-Admin-Key`. The server compares it in constant time over
    SHA-256 digests.
  - A key authenticates only on `/api/admin/*`.
- **`ToyArt:Admin:Enabled=false` removes the routes.** Their paths answer 404 TAE8505, as unknown
  paths do.
- **`ToyArt:Admin:Port` restricts admin routes to connections whose local port is that port.**
  - The check uses `HttpContext.Connection.LocalPort`, never the `Host` header, so it cannot be
    spoofed.
  - Other ports answer 404 TAE8505, as if the route did not exist.
  - The Game lists the port in its `Urls`, usually bound to `127.0.0.1`. If no address uses it,
    the server logs TAE8510 at start.
- **An append-only `audit_log` table** in the Game's database records who, what, when and from
  where. It covers:
  - admin actions: kicks, broadcasts, backups, exports and imports;
  - role changes, including the `Auth:Admins` bootstrap;
  - Project document saves and deletes, and Asset uploads.

  Admins read it at `GET /api/admin/audit`. Entries older than `ToyArt:Audit:RetentionDays` (90)
  are pruned daily.

## Consequences

Positive:

- Operators can scrape metrics and trigger backups from scripts without a browser session.
- An admin port on loopback keeps the admin API off the public network with one setting.
- The audit trail lives in the Game's database, so every backup contains it.

Negative:

- API keys are shared secrets in configuration. Rotating a key means a restart with the new
  list.
- The audit log stores IP addresses, which are personal data. The retention period bounds how
  long they are kept.

## Alternatives considered

- **A separate admin process or host.** A second deployment that needs access to the same
  storage.
- **Restricting by `Host` header (`RequireHost`).** Clients choose that header, so it can be
  spoofed.
- **Audit entries only in the log stream.** Easy to lose, and admins cannot query them from the
  server.
