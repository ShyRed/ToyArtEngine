/**
 * The Level shard of an M21 e2e run (M21 contract §20.2): the slow Look Target specs
 * (`look_targets.e2e.ts`, `render_nodes.e2e.ts`) open Levels whose cold open at `high` takes
 * minutes on SwiftShader, so CI runs them in several shards that each take a few Levels (and, for
 * the Glade, a few Qualities):
 *
 * - `TOYART_E2E_LEVELS`: comma-separated `?level=` names this run opens; unset or empty is every
 *   Level;
 * - `TOYART_E2E_QUALITIES`: comma-separated Qualities this run checks (`look_targets.e2e.ts`
 *   steps and its warm-up at `high`, `render_nodes.e2e.ts` entries at their Quality); unset or
 *   empty is every Quality.
 *
 * `.github/workflows/ci.yml` sets both from the matrix entry's `levels` and `qualities`, and
 * `e2e_shards_test.ts` checks that every Level (and Quality) runs in exactly one shard. Pure apart
 * from {@link levelShardFromEnv}; not a test file.
 *
 * @module
 */

/** The Levels and Qualities one run takes; `undefined` is "all". */
export interface LevelShard {
  readonly levels?: readonly string[];
  readonly qualities?: readonly string[];
}

/** `"a, b"` → `["a", "b"]`; unset, empty or only commas → `undefined` (all). */
function parseList(value: string | undefined): string[] | undefined {
  const items = (value ?? "").split(",").map((item) => item.trim()).filter((item) => item !== "");
  return items.length === 0 ? undefined : items;
}

/** The shard of the two values as CI writes them. */
export function parseLevelShard(
  levels: string | undefined,
  qualities: string | undefined,
): LevelShard {
  return { levels: parseList(levels), qualities: parseList(qualities) };
}

/** The shard of this run (`TOYART_E2E_LEVELS`, `TOYART_E2E_QUALITIES`). */
export function levelShardFromEnv(): LevelShard {
  return parseLevelShard(
    Deno.env.get("TOYART_E2E_LEVELS"),
    Deno.env.get("TOYART_E2E_QUALITIES"),
  );
}

/** Whether the run opens the Level `name`. */
export function inLevelShard(shard: LevelShard, name: string): boolean {
  return shard.levels === undefined || shard.levels.includes(name);
}

/** The Qualities of `all` this run checks, in the order of `all`. */
export function shardQualities<T extends string>(shard: LevelShard, all: readonly T[]): T[] {
  const qualities = shard.qualities;
  return qualities === undefined ? [...all] : all.filter((quality) => qualities.includes(quality));
}

/**
 * Whether the run checks `quality`: every spec of a Look Target shard filters by Quality, so a
 * Level split over two shards by Quality runs each check once (a `render_nodes.e2e.ts` entry at
 * its own Quality).
 */
export function inQualityShard(shard: LevelShard, quality: string): boolean {
  return shard.qualities === undefined || shard.qualities.includes(quality);
}

/** What `look_targets.e2e.ts` does with one Look Target Level in a shard. */
export interface LookLevelPlan<T extends string> {
  /** The Qualities to check, the page's opening Quality first. */
  readonly qualities: readonly T[];
  /** True when the shard checks `high`: the page opens cold there and runs the §9.2 warm-up. */
  readonly warmUp: boolean;
}

/**
 * The plan of Level `name` in `shard`, or null when the shard does not open it: its Qualities of
 * `all` in Quality order, except that `high` (the warm-up's cold open) comes first when present.
 */
export function lookLevelPlan<T extends string>(
  shard: LevelShard,
  name: string,
  all: readonly T[],
): LookLevelPlan<T> | null {
  if (!inLevelShard(shard, name)) return null;
  const qualities = shardQualities(shard, all);
  if (qualities.length === 0) return null;
  const high = qualities.find((quality) => quality === "high");
  if (high === undefined) return { qualities, warmUp: false };
  return { qualities: [high, ...qualities.filter((quality) => quality !== high)], warmUp: true };
}

/** The log line of a Level another shard runs. */
export function otherShardNote(name: string, what: string): string {
  return `${what}: Level ${name} runs in another shard (TOYART_E2E_LEVELS)`;
}
