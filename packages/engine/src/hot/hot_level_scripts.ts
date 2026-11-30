/**
 * Hot-replaceable Level Scripts (M08 §18): in dev builds the Project Definition's Level Scripts
 * are registered as small forwarders to a table, so a Project Definition hot update can swap the
 * functions without re-registering names in the `levelScripts` Resource (which rejects duplicates,
 * TAE7303). A Level loaded later runs the new code; a Level already running keeps its state.
 *
 * Internal module.
 *
 * @module
 */

import type { LevelScript } from "@toyart/world";

/** The forwarders of one Game and the table behind them. */
export interface HotLevelScripts {
  /** What to register: forwarders in dev builds, the scripts themselves otherwise. */
  readonly scripts: Readonly<Record<string, LevelScript>> | undefined;
  /**
   * Swaps the functions of names registered at creation. Returns the names that changed and the
   * names that cannot be added without a reload (new names; removed names keep the old code).
   */
  update(
    next: Readonly<Record<string, LevelScript>> | undefined,
  ): { readonly replaced: readonly string[]; readonly skipped: readonly string[] };
}

/** Wraps `initial` in forwarders when `hot` (dev builds); otherwise passes it through unchanged. */
export function createHotLevelScripts(
  initial: Readonly<Record<string, LevelScript>> | undefined,
  hot: boolean,
): HotLevelScripts {
  const table = new Map<string, LevelScript>(Object.entries(initial ?? {}));
  let scripts = initial;
  if (hot && initial !== undefined) {
    const forwarders: Record<string, LevelScript> = {};
    for (const name of table.keys()) {
      forwarders[name] = (world, ctx) => table.get(name)!(world, ctx);
    }
    scripts = forwarders;
  }
  return {
    scripts,
    update(next) {
      const replaced: string[] = [];
      const skipped: string[] = [];
      if (!hot) return { replaced, skipped };
      for (const [name, script] of Object.entries(next ?? {})) {
        if (!table.has(name)) skipped.push(`levelScript ${name}: new Level Scripts need a reload`);
        else if (table.get(name) !== script && typeof script === "function") {
          table.set(name, script);
          replaced.push(name);
        }
      }
      return { replaced, skipped };
    },
  };
}
