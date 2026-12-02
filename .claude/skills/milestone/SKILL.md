---
name: milestone
description: Build one roadmap milestone end to end (contract, workflow, verify, PR, merge), then stop.
disable-model-invocation: true
argument-hint: "[milestone, e.g. M06; default: the next planned one]"
---

Build exactly one milestone: the one named in the arguments, or else the first `planned` row in
`docs/roadmap/README.md` whose dependencies are all `done`. Running this skill is the user's
go-ahead for that milestone and the opt-in to run it as a workflow. After its PR merges, stop and
wait for the user; the next milestone needs a new `/milestone`.

Every agent gets the `effort` (and `model`) of its stage from the table below; the levels and what
belongs to each are defined in `CLAUDE.md` ("Effort for sub-agents"). `xhigh` and `max` are never
used.

| Stage                                                  | Who               | Effort       |
| ------------------------------------------------------ | ----------------- | ------------ |
| Scout: inventory of files, APIs and docs the work hits | workflow agents   | low (Sonnet) |
| Runtime API contract and ADRs                          | main session      | session      |
| Implementation streams                                 | workflow agents   | medium       |
| Integration of the streams                             | one agent         | high         |
| Adversarial review, one agent per lens                 | workflow agents   | high         |
| Verify defects, one agent per area                     | workflow agents   | high         |
| Fixes, one agent per area                              | workflow agents   | medium       |
| Verification runs, diff scan, screenshots              | agents or session | low (Sonnet) |

## Steps

1. **Branch.** From an up-to-date `main`: `feat/mNN-<slug>`. Done when the branch exists and the
   tree is clean.
2. **Read.** The milestone page (`docs/roadmap/mNN-*.md`), each of its feature IDs in
   `docs/features.md`, `docs/architecture/overview.md`, the ADRs it names, and the earlier runtime
   API contracts. Done when every feature ID maps to a package and a deliverable.
3. **Contract.** Write `docs/architecture/mNN-runtime-api.md` in the style of the earlier ones, plus
   an ADR for each decision that is costly to reverse. Done when every exit criterion of the
   milestone page is testable against the contract.
4. **Build.** One workflow: scout → streams → integrate → review → verify findings → fix. Streams
   run in parallel only on disjoint files (`isolation: "worktree"` when they write). Record each
   deviation from the contract in the contract as an "Implementation note". Keep the review cheap:
   - Each reviewer tags a finding `defect` (behaviour that can go wrong at runtime) or `gap` (a
     missing test, a stale doc, a contract mismatch with no runtime effect).
   - After all reviewers return, group the findings by area (the package, `server/`, `apps/` or
     `tools/` folder their files sit in), so the same problem found by two lenses lands in one group.
   - One verifier per area receives that area's defects, merges duplicates and tries to refute each;
     never one verifier per finding. Gaps skip verification.
   - One fix agent per area (disjoint files) fixes the confirmed defects and the gaps, after checking
     each gap is real, and reports the ones it rejects.

   Done when every confirmed finding is fixed and every exit criterion has a test.
5. **Verify.** The Definition of done in `AGENTS.md`, with `TOYART_E2E=1 deno task verify`; then
   `deno task template:smoke`, so the milestone is also verified inside a freshly generated Game
   (`--mode run` on a machine without the C++ toolchain for Native AOT; CI's `template-aot` job
   covers the publish); then a browser check of the sandbox and the demo on their dev servers with
   no console errors, and screenshots sent to the user. Keep every CI job at 10 minutes or less: a slow new e2e file gets
   its own shard in `.github/workflows/ci.yml`. Done when all of it is green.
6. **Record.** The milestone page gets its status, deliverables and open issues; `AGENTS.md` names
   the new milestone in its status line and map; the "Status" section of the root `README.md`
   stays a brief summary of where the project is (a short paragraph: done milestones, what a Game
   can do now, what comes next), never a per-milestone changelog; the milestone page holds what it
   delivered. Done when the docs describe what was built.
7. **PR.** Scan the diff for private data, local paths and names of commercial games, franchises,
   publishers or characters; push; open the PR with a title of at most 65 characters and the
   sections Summary, Decisions made for you, Manual checks for you, Verification. Bind it to the
   session with Auto-fix on. Done when the PR is open and monitored.
8. **Merge.** On green CI with no open review comments: squash-merge with a hand-written message
   (rules in `CONTRIBUTING.md`, "Commit messages"), update `main`, and stop. Done when `main`
   contains the milestone and the user has the summary.
