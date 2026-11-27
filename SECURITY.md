# Security policy

ToyArtEngine is pre-alpha. There are no releases yet, so there is no supported version; fixes land on
`main`.

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull request:

- Use GitHub's **"Report a vulnerability"** button on the repository's **Security** tab (private
  vulnerability reporting).

Include what you found, how to reproduce it, and what an attacker could do with it. You will get an
answer as soon as possible; please give us a reasonable time to fix the problem before you disclose
it publicly.

## Scope

Of most interest are problems in the game server (`server/`: authentication, Rooms, the protocol,
persistence, asset storage) and anything that lets one Player affect another Player's client or data.
The server owns world state and validates everything Players send (`docs/architecture/overview.md`),
so a way to bypass that validation counts as a vulnerability.
