/**
 * The `E2E plan` job of `.github/workflows/ci.yml` (ADR 0130, QA-26 M24 §8, ADR 0134), run as
 * `deno run ... apps/sandbox/e2e/ci_shards.ts`. Reads:
 *
 * - `CI_SHARDS`: comma-separated shard names of a `workflow_dispatch` run (exactly those run);
 * - `CI_RENDERER`: the dispatch input `renderer` (`swiftshader` or `llvmpipe`, M24 §7.4);
 * - `CI_CHANGED_FILES`: the changed paths (newline- or comma-separated), else
 * - `CI_BASE_SHA`: a pull request's base commit, whose `git diff --name-only <base>...HEAD` lists
 *   them.
 *
 * Without a selection or changed paths (pushes, the schedule, a dispatch without `shards`) every
 * shard runs. Writes `shards` (the matrix) and `any` (`"true"`/`"false"`) to `$GITHUB_OUTPUT` and
 * the selected shards, each with the first changed file that selected it, to
 * `$GITHUB_STEP_SUMMARY`. Not a test file.
 *
 * @module
 */

import { buildE2eImportGraph } from "./ci_import_graph.ts";
import { explainShardSelection } from "./ci_paths.ts";
import { parseCiRenderer, type PlannedShard, planShards } from "./ci_shards.ts";
import { e2eFiles, SERVED_APPS } from "./serve_and_test.ts";

/** What the plan decided. */
export interface E2ePlan {
  readonly shards: readonly PlannedShard[];
  /** Shard name → the first changed file that selected it; empty when nothing was path-selected. */
  readonly selectedBy: ReadonlyMap<string, string>;
  /** The changed paths, or null when the plan did not select by path. */
  readonly changedFiles: readonly string[] | null;
}

/** `CI_CHANGED_FILES` as a list (newline- or comma-separated; empty entries dropped). */
export function parseChangedFiles(value: string): string[] {
  return value.split(/[\n,]/).map((line) => line.trim()).filter((line) => line !== "");
}

/** The job summary of a plan. */
export function planSummary(plan: E2ePlan): string {
  const lines = ["## E2E plan", ""];
  if (plan.changedFiles === null) {
    lines.push(`Every planned shard runs (${plan.shards.length}): no path selection.`);
    return `${lines.join("\n")}\n`;
  }
  lines.push(
    `${plan.changedFiles.length} changed file(s) select ${plan.shards.length} shard(s) ` +
      "(apps/sandbox/e2e/ci_paths.ts).",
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
  const renderer = parseCiRenderer(Deno.env.get("CI_RENDERER"));
  const selection = (Deno.env.get("CI_SHARDS") ?? "").trim();
  const all = planShards(selection, renderer);
  if (selection !== "") return { shards: all, selectedBy: new Map(), changedFiles: null };
  const listed = Deno.env.get("CI_CHANGED_FILES");
  const baseSha = (Deno.env.get("CI_BASE_SHA") ?? "").trim();
  const changedFiles = listed !== undefined && listed.trim() !== ""
    ? parseChangedFiles(listed)
    : baseSha !== ""
    ? await changedSince(baseSha)
    : null;
  if (changedFiles === null) return { shards: all, selectedBy: new Map(), changedFiles: null };
  const graph = await buildE2eImportGraph(await allE2eFiles());
  const selectedBy = explainShardSelection(changedFiles, all, graph);
  return { shards: all.filter((shard) => selectedBy.has(shard.name)), selectedBy, changedFiles };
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
