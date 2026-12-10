/**
 * The `E2E plan` job of `.github/workflows/ci.yml` (ADR 0130, QA-26 M24 §8, ADR 0134, ADR 0136),
 * run as `deno run ... apps/sandbox/e2e/ci_shards.ts`. Reads:
 *
 * - `CI_SHARDS`: comma-separated shard names of a `workflow_dispatch` run (exactly those run, of
 *   any tier);
 * - `CI_EVENT`: the run's `github.event_name`; a `pull_request` plans only the `pr` tier, the smoke
 *   set, and every other event every shard (`tierOfEvent` in `ci_shards.ts`, ADR 0136);
 * - `CI_CHANGED_FILES`: the changed paths (newline- or comma-separated), else
 * - `CI_BASE_SHA`: a pull request's base commit, whose `git diff --name-only <base>...HEAD` lists
 *   them.
 *
 * Changed paths narrow the tier's shards further (`ci_paths.ts`): the selection runs over every
 * shard and keeps the tier's, so a file that only full-tier shards need selects no smoke shard.
 * Without changed paths (pushes, the schedule, a dispatch without `shards`) the tier's shards all
 * run. Writes `shards` (the matrix) and `any` (`"true"`/`"false"`) to `$GITHUB_OUTPUT` and the
 * plan, each selected shard with the first changed file that selected it, to
 * `$GITHUB_STEP_SUMMARY`. Not a test file.
 *
 * @module
 */

import { buildE2eImportGraph } from "./ci_import_graph.ts";
import { explainShardSelection } from "./ci_paths.ts";
import {
  type PlannedShard,
  planShards,
  shardsOfTier,
  type ShardTier,
  tierOfEvent,
} from "./ci_shards.ts";
import { e2eFiles, SERVED_APPS } from "./serve_and_test.ts";

/** What the plan decided. */
export interface E2ePlan {
  readonly shards: readonly PlannedShard[];
  /** The tier the run planned, or null when a dispatch named its shards. */
  readonly tier: ShardTier | null;
  /** Shard name → the first changed file that selected it; empty when nothing was path-selected. */
  readonly selectedBy: ReadonlyMap<string, string>;
  /** The changed paths, or null when the plan did not select by path. */
  readonly changedFiles: readonly string[] | null;
}

/** The inputs of {@link planE2e}. */
export interface E2ePlanInput {
  /** `CI_SHARDS`: comma-separated shard names, empty for the run's tier. */
  readonly selection: string;
  /** `CI_EVENT`: the run's `github.event_name` (empty for a local run). */
  readonly event: string;
  /** The changed paths, or null when the run does not select by path. */
  readonly changedFiles: readonly string[] | null;
  /** The e2e import graph (`ci_import_graph.ts`); read only when `changedFiles` is not null. */
  readonly importGraph: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Decides the plan (see the module comment). Throws on an unknown shard name. */
export function planE2e(input: E2ePlanInput): E2ePlan {
  const selection = input.selection.trim();
  const all = planShards(selection);
  if (selection !== "") {
    return { shards: all, tier: null, selectedBy: new Map(), changedFiles: null };
  }
  const tier = tierOfEvent(input.event);
  const candidates = shardsOfTier(all, tier);
  if (input.changedFiles === null) {
    return { shards: candidates, tier, selectedBy: new Map(), changedFiles: null };
  }
  const inTier = new Set(candidates.map((shard) => shard.name));
  const selectedBy = new Map(
    [...explainShardSelection(input.changedFiles, all, input.importGraph)]
      .filter(([name]) => inTier.has(name)),
  );
  return {
    shards: candidates.filter((shard) => selectedBy.has(shard.name)),
    tier,
    selectedBy,
    changedFiles: input.changedFiles,
  };
}

/** `CI_CHANGED_FILES` as a list (newline- or comma-separated; empty entries dropped). */
export function parseChangedFiles(value: string): string[] {
  return value.split(/[\n,]/).map((line) => line.trim()).filter((line) => line !== "");
}

/** The job summary of a plan. */
export function planSummary(plan: E2ePlan): string {
  const lines = ["## E2E plan", ""];
  const scope = plan.tier === null
    ? "the shards the dispatch named"
    : plan.tier === "pr"
    ? "the pull request smoke tier (ADR 0136)"
    : "every shard (full run)";
  if (plan.changedFiles === null) {
    lines.push(`${plan.shards.length} shard(s) run: ${scope}, no path selection.`);
    return `${lines.join("\n")}\n`;
  }
  lines.push(
    `${plan.changedFiles.length} changed file(s) select ${plan.shards.length} shard(s) of ` +
      `${scope} (apps/sandbox/e2e/ci_paths.ts).`,
  );
  if (plan.shards.length === 0) {
    lines.push("", "No e2e shard selected for these paths.");
    return `${lines.join("\n")}\n`;
  }
  lines.push("", "| Shard | Selected by |", "| - | - |");
  for (const shard of plan.shards) {
    lines.push(`| ${shard.name} | \`${plan.selectedBy.get(shard.name) ?? ""}\` |`);
  }
  return `${lines.join("\n")}\n`;
}

/** `git diff --name-only <base>...HEAD` in the repository. */
async function changedSince(baseSha: string): Promise<string[]> {
  const output = await new Deno.Command("git", {
    args: ["diff", "--name-only", `${baseSha}...HEAD`],
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!output.success) {
    throw new Error(`git diff ${baseSha}...HEAD: ${new TextDecoder().decode(output.stderr)}`);
  }
  return parseChangedFiles(new TextDecoder().decode(output.stdout));
}

/** Every `*.e2e.ts` file of the served apps (repository-relative). */
async function allE2eFiles(): Promise<string[]> {
  return (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app)))).flat();
}

/** The plan from the environment (see the module comment). */
export async function planFromEnv(): Promise<E2ePlan> {
  const selection = (Deno.env.get("CI_SHARDS") ?? "").trim();
  const event = Deno.env.get("CI_EVENT") ?? "";
  if (selection !== "") {
    return planE2e({ selection, event, changedFiles: null, importGraph: new Map() });
  }
  const listed = Deno.env.get("CI_CHANGED_FILES");
  const baseSha = (Deno.env.get("CI_BASE_SHA") ?? "").trim();
  const changedFiles = listed !== undefined && listed.trim() !== ""
    ? parseChangedFiles(listed)
    : baseSha !== ""
    ? await changedSince(baseSha)
    : null;
  const importGraph = changedFiles === null
    ? new Map()
    : await buildE2eImportGraph(await allE2eFiles());
  return planE2e({ selection, event, changedFiles, importGraph });
}

/** Plans, writes the outputs and the summary, and prints the shard names. */
export async function runE2ePlan(): Promise<void> {
  const plan = await planFromEnv();
  const lines = `shards=${JSON.stringify(plan.shards)}\nany=${plan.shards.length > 0}\n`;
  const output = Deno.env.get("GITHUB_OUTPUT");
  if (output) await Deno.writeTextFile(output, lines, { append: true });
  const summary = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summary) await Deno.writeTextFile(summary, planSummary(plan), { append: true });
  console.log(plan.shards.map((shard) => shard.name).join(", ") || "(no e2e shard)");
}
