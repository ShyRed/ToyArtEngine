/**
 * Path-selected e2e shards (QA-26, M24 §8, ADR 0134): the **Shard Path Table** and
 * {@link selectShards}, which the `E2E plan` job of `.github/workflows/ci.yml` runs on a pull
 * request over the files it changes. For each changed file, in this order:
 *
 * 1. the shards whose e2e files import it (the static graph of `ci_import_graph.ts`; an e2e file
 *    imports itself);
 * 2. else the first matching rule of {@link SHARD_PATH_RULES} (`"none"` selects nothing);
 * 3. else every shard.
 *
 * A change outside the table and the graph therefore runs everything: the table only ever narrows
 * what a reviewer has reasoned about. On a pull request the plan then keeps only the smoke tier's
 * shards (ADR 0136, `ci_plan.ts`), so "everything" there is the whole smoke set. Not a test file.
 *
 * @module
 */

import { CI_SHARDS, type PlannedShard } from "./ci_shards.ts";
import { matchesFilter, parsePrefixes } from "./serve_and_test.ts";

/** One rule of the Shard Path Table. */
export interface ShardPathRule {
  /** Glob patterns relative to the repository root (`**` allowed). */
  readonly paths: readonly string[];
  /** Shard names, or "none". */
  readonly shards: readonly string[] | "none";
  /** Why, for reviewers. */
  readonly reason: string;
}

/** The names of the shards in {@link CI_SHARDS} that `keep` accepts. */
function shardNames(keep: (shard: (typeof CI_SHARDS)[number]) => boolean): string[] {
  return CI_SHARDS.filter(keep).map((shard) => shard.name);
}

/** The shards that read the Budget File or the perf tools at run time. */
const PERF_SHARDS: readonly string[] = [
  ...shardNames((shard) => shard.name.startsWith("frame-budget-")),
  "perf-e2e",
  ...shardNames((shard) => shard.name.startsWith("memory-")),
  ...shardNames((shard) =>
    shard.only.some((prefix) => prefix === "look_targets" || prefix === "look_load")
  ),
];

/** The Shard Path Table, first match wins (M24 §8). */
export const SHARD_PATH_RULES: readonly ShardPathRule[] = [
  {
    paths: ["apps/*/content/**/*.md"],
    shards: shardNames(() => true),
    reason: "a Content Folder's Markdown is content an app may import, not documentation",
  },
  {
    paths: ["docs/**", "**/*.md", "CONTEXT.md", "LICENSE"],
    shards: "none",
    reason: "documentation runs no e2e test",
  },
  {
    paths: ["server/**"],
    shards: shardNames((shard) => shard.dotnet === true),
    reason: "the server is exercised by the shards that start the DevHost",
  },
  {
    paths: ["templates/**"],
    shards: "none",
    reason: "the template jobs cover the templates",
  },
  {
    paths: ["tools/soak/**"],
    shards: [...shardNames((shard) => shard.name.startsWith("memory-")), "critical"],
    reason: "the Soak Bots run in the memory shards; critical.e2e.ts reads the admin API through " +
      "soak_sampler.ts",
  },
  {
    paths: ["tools/perf/budgets.json", "tools/perf/budgets.ts", "tools/perf/download_budget.ts"],
    shards: [...PERF_SHARDS, "demo"],
    reason: "the Budget File also holds the download limit the demo smoke e2e checks through " +
      "download_budget.ts (M22 §18)",
  },
  {
    paths: ["tools/perf/**"],
    shards: PERF_SHARDS,
    reason: "the perf tools feed the frame budget, perf, memory and Look Target checks " +
      "(budgets.ts reads budgets.json at run time, so no import graph sees it)",
  },
  {
    paths: ["packages/editor/**"],
    shards: ["editor", "editor-server", "procgen", "rest"],
    reason: "the editor is opened by the editor shards, procgen_paint.e2e.ts (the Kit brush) and " +
      "the rest shard's smoke checks",
  },
];

/**
 * A glob as a whole-path regular expression: `**` matches any run of characters (followed by a
 * slash, also no folder at all), `*` any run without `/`, `?` one character without `/`.
 */
export function globRegExp(glob: string): RegExp {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        source += "(?:.*/)?";
        i += 2;
      } else {
        source += ".*";
        i += 1;
      }
    } else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

/** The first rule of `rules` with a pattern matching `path`, or null. */
export function matchingRule(
  path: string,
  rules: readonly ShardPathRule[] = SHARD_PATH_RULES,
): ShardPathRule | null {
  return rules.find((rule) => rule.paths.some((glob) => globRegExp(glob).test(path))) ?? null;
}

/** Whether `shard` runs the e2e file `file` (repository-relative), by its prefix filters. */
function runsFile(shard: PlannedShard, file: string): boolean {
  const name = file.slice(file.lastIndexOf("/") + 1);
  return matchesFilter(name, { only: parsePrefixes(shard.only), skip: parsePrefixes(shard.skip) });
}

/** The shards `file` selects by the three steps of {@link selectShards}. */
function shardsOfFile(
  file: string,
  shards: readonly PlannedShard[],
  importGraph: ReadonlyMap<string, ReadonlySet<string>>,
  rules: readonly ShardPathRule[],
): readonly PlannedShard[] {
  const importers = importGraph.get(file);
  if (importers !== undefined && importers.size > 0) {
    const running = shards.filter((shard) => [...importers].some((e2e) => runsFile(shard, e2e)));
    if (running.length > 0) return running;
  }
  const rule = matchingRule(file, rules);
  if (rule === null) return shards;
  if (rule.shards === "none") return [];
  const names = rule.shards;
  return shards.filter((shard) => names.includes(shard.name));
}

/**
 * Each selected shard's name with the first changed file that selected it, in shard order (the
 * plan's job summary).
 */
export function explainShardSelection(
  changedFiles: readonly string[],
  shards: readonly PlannedShard[],
  importGraph: ReadonlyMap<string, ReadonlySet<string>>,
  rules: readonly ShardPathRule[] = SHARD_PATH_RULES,
): Map<string, string> {
  const firstFile = new Map<string, string>();
  for (const raw of changedFiles) {
    const file = raw.trim().replaceAll("\\", "/").replace(/^\.\//, "");
    if (file === "") continue;
    for (const shard of shardsOfFile(file, shards, importGraph, rules)) {
      if (!firstFile.has(shard.name)) firstFile.set(shard.name, file);
    }
  }
  const ordered = new Map<string, string>();
  for (const shard of shards) {
    const file = firstFile.get(shard.name);
    if (file !== undefined) ordered.set(shard.name, file);
  }
  return ordered;
}

/** The shards a change needs: for each file, the shards whose e2e files import it (static graph of
 * `apps/sandbox/e2e/*.e2e.ts`), else the first matching rule, else every shard. */
export function selectShards(
  changedFiles: readonly string[],
  shards: readonly PlannedShard[],
  importGraph: ReadonlyMap<string, ReadonlySet<string>>,
): readonly PlannedShard[] {
  const selected = explainShardSelection(changedFiles, shards, importGraph);
  return shards.filter((shard) => selected.has(shard.name));
}
