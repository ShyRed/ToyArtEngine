# 0116. Trusted Publishing to nuget.org instead of a stored API key

- Status: Accepted
- Date: 2026-12-07
- Supersedes: the nuget.org credential in [0110](0110-tag-triggered-releases-with-a-staging-feed.md)

## Context

ADR 0110 pushes stable versions to nuget.org with a `NUGET_API_KEY` secret in the `release`
environment. A stored key is long-lived: it has to be created, scoped, rotated before it expires,
and it can leak. nuget.org now offers Trusted Publishing: a GitHub Actions job proves who it is
with a short-lived OIDC token, and nuget.org exchanges that token for an API key that is valid
for one hour, if the token matches a policy the package owner set up. SEC-10 asks that release
secrets live only in CI; with Trusted Publishing there is no release secret at all.

A Trusted Publishing policy for the `ToyArtEngine.*` packages exists on nuget.org: repository
`ShyRed/ToyArtEngine`, workflow `release.yml`, environment `release`, scope "push new packages
and package versions".

## Decision

- **The `publish-nuget` job of `release.yml` uses Trusted Publishing.** It runs in the `release`
  environment with `permissions: id-token: write`, calls `NuGet/login@v1` with the nuget.org
  profile name of the package owner right before the push, and pushes with the key it returns.
- **The profile name is written in the workflow,** not kept as a secret. It is the public owner
  name shown on every package page; a secret would hide nothing and add a setting to keep in sync.
- **No `NUGET_API_KEY` secret.** The environment `release` stays: the policy only accepts tokens
  from a job in that environment, so environment protection rules (required reviewers, tag
  filters) also guard nuget.org.
- Everything else in ADR 0110 stands: pre-releases go only to the staging feed, stable versions
  reach nuget.org only after the staging install passed.

## Consequences

Positive:

- Nothing to create, rotate or leak. A fork, another workflow file or a job outside the `release`
  environment gets no key.
- The key lives one hour and is requested right before the push.

Negative:

- Publishing depends on nuget.org's token exchange; if it is down, a rerun of the job is needed.
- Renaming the repository, the workflow file or the environment breaks publishing until the
  policy is updated on nuget.org.

## Alternatives considered

- **Keep the stored API key (ADR 0110).** Works everywhere, but it is the long-lived secret that
  Trusted Publishing removes.
- **The profile name as a secret, as Microsoft's example suggests.** Hides a public name and adds
  a setting a maintainer has to create.
