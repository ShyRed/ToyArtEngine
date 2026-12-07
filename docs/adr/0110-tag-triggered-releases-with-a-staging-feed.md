# 0110. Tag-triggered releases: pre-releases to a staging feed, stable versions to nuget.org

- Status: Accepted (nuget.org credential superseded by [0116](0116-trusted-publishing-to-nuget-org.md))
- Date: 2026-12-07

## Context

DIST-08 asks CI to build, test, pack and publish the five lockstep NuGet packages (ADR 0014, ADR
0107) on a tag, with a changelog. Versions come from one `VersionPrefix` in
`Directory.Build.props`. Before 1.0 the pipeline has to be practised on pre-release versions that
real Games can install, without filling nuget.org with packages that might be broken. Release
secrets live only in CI (SEC-10).

## Decision

- **A tag `vX.Y.Z` or `vX.Y.Z-<pre>` starts `.github/workflows/release.yml`.** `X.Y.Z` must equal
  `VersionPrefix` and `<pre>` becomes `VersionSuffix`. A mismatch fails the first job (TAE9711).
- **The tagged commit is built, tested and packed once.** The packages are smoke-tested from a
  local folder (QA-15) before anything is published.
- **Every release goes to the staging feed:** GitHub Packages of the repository owner, pushed
  with the workflow's `GITHUB_TOKEN`. A job then installs the templates and packages **from that
  feed into a clean folder** and runs the template smoke test against them.
- **Stable versions (no `<pre>`) also go to nuget.org.** They are pushed with the `NUGET_API_KEY`
  secret of the `release` environment, after the staging install passed.
- **The changelog is the release notes.** `CHANGELOG.md` must have a section for the exact version
  (TAE9712). A section with breaking changes must link an upgrade page `docs/upgrading/X.Y.Z.md`
  (TAE9713). The GitHub release carries that section and the `.nupkg` files.
- **No author signing for now.** nuget.org repository-signs every package. Author signing needs
  a code-signing certificate and is revisited before 1.0 (M19).

## Consequences

Positive:

- A release is a tag. Its steps and their order are code, reviewed like any other code.
- Anyone with a GitHub token can install a pre-release, so templates and upgrades can be
  practised before nuget.org sees a version.

Negative:

- Installing from GitHub Packages needs authentication even for public packages. The guides say
  how.
- A failed publish after a partial push needs a new tag. Versions are never pushed twice:
  `--skip-duplicate` makes a rerun safe, but it cannot overwrite a version.

## Alternatives considered

- **Publishing pre-releases to nuget.org.** Simplest for users, but every practice run becomes a
  permanent public version.
- **A version computed from git history (MinVer, Nerdbank).** No file edit per release, but the
  version is no longer visible in the repository, and the template default must equal it.
- **A manual `workflow_dispatch` release.** No tag would tie the published version to a commit.
