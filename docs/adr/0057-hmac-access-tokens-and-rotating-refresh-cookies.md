# 0057. HMAC access tokens and rotating refresh cookies

- Status: Accepted
- Date: 2026-11-30

## Context

SRV-08 and SEC-01 ask for short-lived signed access tokens (15 minutes), rotating refresh tokens
(30 days) stored hashed on the server, revocation on logout and no tokens in URLs. The server is a
Native AOT binary (ADR 0009) with every dependency AOT-safe, and SEC-10 wants the signing key from
the environment. The M06 roadmap left open whether to sign tokens by hand or use a JWT library.
The client is a browser page whose scripts may one day include a third-party bug, so where the
long-lived credential lives matters more than the token format.

## Decision

- **Access tokens** are `tae1.<payload>.<mac>`: base64url JSON `{ v, sub, sid, roles, iat, exp }`
  and an HMAC-SHA256 over `"tae1." + payload` with the configured key (a previous key is still
  accepted, for rotation). They are validated by a custom ASP.NET Core authentication handler that
  also checks the Session is not revoked (one indexed lookup), so logout takes effect at once. The
  client keeps them in memory only and sends them as `Authorization: Bearer`.
- **Refresh tokens** are 256-bit random values sent only as the cookie `toyart_refresh`
  (`HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, `Secure` outside plain-HTTP Development),
  stored as SHA-256 per Session. Every refresh marks the token used and issues the next one;
  presenting a used token revokes the whole Session (reuse detection).
- **CSRF:** refresh and logout also require the header `X-ToyArt-Csrf: 1`; the server sends no CORS
  headers, so other origins cannot add it.
- **Signing key:** `ToyArt:Auth:SigningKey` (base64, at least 32 bytes) from configuration or the
  environment; missing outside Development and Testing stops startup with TAE8501; Development
  generates an ephemeral key.
- **Passwords:** PBKDF2-HMAC-SHA256 with at least 600,000 iterations, a 16-byte salt and a
  self-describing hash string, so iterations can rise later with rehash on sign-in.

## Consequences

Positive:

- No token library: about a hundred lines with one fixed algorithm, trivially AOT-safe, no
  algorithm-confusion class of bugs.
- A script on the page can never read the 30-day credential; a stolen access token expires within
  15 minutes and dies at logout.
- Reuse detection turns a stolen refresh token into a revoked Session instead of a silent takeover.

Negative:

- The token format is ours: other services cannot validate it with standard JWT tooling (a JWT
  issuer can be added behind `IAuthProvider` later if a Game needs one).
- Every authenticated request costs one SQLite lookup for the Session.
- Cross-origin clients (a client on another origin than the server) cannot use the refresh cookie;
  M06 supports one origin only.

## Alternatives considered

- **JWT with `JwtBearer` and IdentityModel.** Standard, but several packages, algorithm
  negotiation and claims mapping the engine does not need, for the same security.
- **ASP.NET Core `AddBearerToken` with Data Protection.** Encrypted tokens need a persisted key
  ring; refresh rotation with reuse detection still needs server-side records.
- **Refresh token in `localStorage`.** Readable by any script on the origin.
