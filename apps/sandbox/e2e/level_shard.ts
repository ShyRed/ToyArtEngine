/**
 * The Level shard of an M21 e2e run (M21 contract §20.2): the slow Look Target specs
 * (`warm_up.e2e.ts`, `look_targets.e2e.ts`, `render_nodes.e2e.ts`) open Levels whose cold open at
 * `high` takes minutes on SwiftShader, so CI runs them in several shards that each take a few
 * Levels (and, for the Glade, a few Qualities):
 *
 * - `TOYART_E2E_LEVELS`: comma-separated `?level=` names this run opens; unset or empty is every
 *   Level;
 * - `TOYART_E2E_QUALITIES`: comma-separated Qualities this run checks (`look_targets.e2e.ts`);
 *   unset or empty is every Quality.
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

/** The log line of a Level another shard runs. */
export function otherShardNote(name: string, what: string): string {
  return `${what}: Level ${name} runs in another shard (TOYART_E2E_LEVELS)`;
}
