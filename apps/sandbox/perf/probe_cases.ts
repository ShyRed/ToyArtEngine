/**
 * The cases of `deno task probe:fps`: which sandbox Level each case opens and what it waits for
 * before measuring. `reference-diorama` is the M03 exit criterion 5 (the default); `procgen-grass`
 * is M11 exit criterion 4 (10,000 grass instances at 60 fps on desktop `high`), which waits until
 * the grass Recipe's generated content is applied (`__toyart.generation.whenIdle()`).
 *
 * Select with `deno task probe:fps --case <name>` (`--case all` runs every case in order).
 *
 * @module
 */

/** One probe case. */
export interface ProbeCase {
  /** The `--case` name; also part of the output file name (`fps-<case>-<date>.json`). */
  readonly name: string;
  /** The page query (the probe adds nothing: quality, renderer and automation are part of it). */
  readonly query: string;
  /** Wait for `__toyart.generation.whenIdle()` before the warm-up. */
  readonly waitForGeneration: boolean;
}

/** Every probe case, the default first. */
export const PROBE_CASES: readonly ProbeCase[] = [
  {
    name: "reference-diorama",
    query: "level=referenceDiorama&quality=high&renderer=webgpu&automation=1",
    waitForGeneration: false,
  },
  {
    name: "procgen-grass",
    query: "level=level.procgen-grass&quality=high&renderer=webgpu&automation=1",
    waitForGeneration: true,
  },
];

/**
 * The cases `args` select: `--case <name>` (repeatable) or `--case all`; none given selects the
 * default case. An unknown name throws with the known names.
 */
export function selectProbeCases(args: readonly string[]): ProbeCase[] {
  const names: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--case" && i + 1 < args.length) names.push(args[++i]);
    else if (args[i].startsWith("--case=")) names.push(args[i].slice("--case=".length));
  }
  if (names.length === 0) return [PROBE_CASES[0]];
  if (names.includes("all")) return [...PROBE_CASES];
  return names.map((name) => {
    const found = PROBE_CASES.find((probe) => probe.name === name);
    if (found === undefined) {
      const known = PROBE_CASES.map((probe) => probe.name).join(", ");
      throw new Error(`Unknown probe case "${name}"; known cases: ${known}, all`);
    }
    return found;
  });
}
