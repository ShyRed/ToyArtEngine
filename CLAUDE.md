@AGENTS.md

## Effort for sub-agents (Claude Code)

Spend reasoning effort where judgement pays. Every `Agent` call and every workflow `agent()` call
passes an explicit `effort` from this table instead of inheriting the session's level; low-effort
work also passes `model: "sonnet"`. The ceiling is `high`.

| Effort | Model   | Work                                                                                                                                                                                                                                |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| low    | Sonnet  | Mechanical work with a checkable result: file inventories and searches, running a command and reporting its output verbatim, codegen, format and asset runs, the pre-push scan of the diff, status and table-row edits, screenshots |
| medium | session | Building to a written spec: implementation streams that follow a runtime API contract, tests, fixtures and migrations, docs and READMEs, fixes whose review finding names the fix                                                   |
| high   | session | Judgement and costly mistakes: runtime API contracts, ADRs, integrating streams, diagnosing hard failures (flaky gates, CI-only failures), adversarial review and verification                                                      |

Between two levels, pick the lower one and escalate: rerun the stage one level higher only when its
result fails review or verification. The main session's own level is the user's choice.

Workflows run only on an explicit opt-in; `/milestone` (`.claude/skills/milestone/`) is the opt-in
for building a roadmap milestone, and it maps its stages to this table.
