/**
 * The e2e shards of CI (ADR 0130): the `e2e` job of `.github/workflows/ci.yml` runs one job per
 * shard, its matrix planned by the `e2e-plan` job from this table (`deno run ...
 * apps/sandbox/e2e/ci_shards.ts`, which runs `ci_plan.ts`); a pull request runs only the shards
 * its changed paths select (`ci_paths.ts`, M24 §8). A `workflow_dispatch` run
 * can plan only some shards (`CI_SHARDS`, comma-separated names), which is how one shard is rerun
 * on its own. `e2e_shards_test.ts` checks that every e2e file and every QA-04 case runs in exactly
 * one shard (the series noted there excepted).
 *
 * Every shard has a {@link ShardTier} (ADR 0136): a pull request runs only the `pr` tier, the
 * smoke set; pushes to `main`, the nightly schedule and dispatches run every shard. A PR job has
 * 10 minutes, a full run's job 20; a file that nears its limit gets its own shard.
 *
 * @module
 */

/**
 * Which runs plan a shard (ADR 0136): `pr` shards are the smoke set every pull request runs (and
 * every full run too); `full` shards run only on pushes to `main`, the nightly schedule and
 * dispatches.
 */
export type ShardTier = "pr" | "full";

/** One shard of the CI e2e matrix. */
export interface CiShard {
  readonly name: string;
  /** The runs that plan this shard ({@link ShardTier}). */
  readonly tier: ShardTier;
  /** `TOYART_E2E_ONLY`: e2e file name prefixes this shard runs (all when empty). */
  readonly only: readonly string[];
  /** `TOYART_E2E_SKIP`: e2e file name prefixes this shard leaves out. */
  readonly skip?: readonly string[];
  /** `TOYART_VISUAL_SHARD`: the QA-04 cases of this job (`index/count`, `visual_shards.ts`). */
  readonly visual?: string;
  /** `TOYART_VISUAL_CASES`: the QA-04 case ids of a smoke shard (`visual_cases.ts`). */
  readonly visualCases?: readonly string[];
  /** `TOYART_E2E_LEVELS` / `TOYART_E2E_QUALITIES` (M21 §20.2, `level_shard.ts`). */
  readonly levels?: string;
  readonly qualities?: string;
  /** `TOYART_E2E_BROWSER` (M18 §17); Chromium when absent. */
  readonly browser?: "firefox" | "webkit";
  /** `TOYART_E2E_FORCE_WEBGL2=1` (M18 §17, M21 §20.2). */
  readonly forceWebgl2?: boolean;
  /** `TOYART_E2E_FRAME_BUDGET_SHARD` (M18 §17, M24 §7.2): a share of the frame budget cases. */
  readonly frameBudget?: string;
  /** `TOYART_E2E_MEMORY_BROWSER` (M18 §17): the memory.e2e.ts session of this shard. */
  readonly memoryBrowser?: "desktop" | "mobile";
  /** Sets up .NET: the shard's e2e files run the DevHost. */
  readonly dotnet?: boolean;
  /** Why the shard exists and why it has its tier, for people reading the table. */
  readonly why: string;
}

/**
 * The number of QA-04 visual shards (M21 §20.2; 12 since M24 §7.2): the cases balanced by their
 * measured seconds (`shard_weights.json`) so every shard's cases stay under 8.5 minutes (M22 §19.1,
 * Implementation note (CI)) and its job under `SHARD_LIMIT_MINUTES` (`tools/ci/shard_durations.ts`).
 */
export const VISUAL_SHARD_COUNT = 12;

const visualShards: CiShard[] = Array.from({ length: VISUAL_SHARD_COUNT }, (_, index) => ({
  name: `visual-${index + 1}`,
  only: ["visual"],
  visual: `${index + 1}/${VISUAL_SHARD_COUNT}`,
  tier: "full",
  why: "QA-04 cases balanced by measured time (shard_weights.json); a series stays in one shard; " +
    "full: Look Target cases take minutes each in SwiftShader (visual-smoke covers pull requests)",
}));

/**
 * The QA-04 cases of the `visual-smoke` shard (ADR 0136): the reference Levels open in seconds
 * without generation, and these five cover both Style Presets, `low` and `medium`, a blend and a
 * negative control (the comparator still fails a changed look).
 */
export const VISUAL_SMOKE_CASES: readonly string[] = [
  "diorama-low",
  "diorama-medium",
  "storybook-low",
  "blend50-medium",
  "negctl-soft-shading",
];

/** The number of frame budget shards (6 since M24 §7.2), balanced by `shard_weights.json`. */
export const FRAME_BUDGET_SHARD_COUNT = 6;

const frameBudgetShards: CiShard[] = Array.from(
  { length: FRAME_BUDGET_SHARD_COUNT },
  (_, index) => ({
    name: `frame-budget-${index + 1}`,
    only: ["frame_budget"],
    frameBudget: `${index + 1}/${FRAME_BUDGET_SHARD_COUNT}`,
    tier: "full",
    why:
      "frame_budget.e2e.ts opens twenty-five pages (since M23 six of the demo) whose SwiftShader compiles take up to " +
      "about two minutes each: a sixth of its cases' measured time per shard (shard_weights.json); " +
      "full: draw-call counts of every Level, slow on SwiftShader",
  }),
);

/** The prefixes every named shard runs; the `rest` shard skips them all. */
const REST_SKIPS = [
  "visual",
  "style_transition",
  "capture",
  "hello",
  "demo",
  "quality",
  "platformer",
  "assets",
  "ui",
  "dev_server",
  "screens_focus",
  "fonts",
  "server",
  "editor",
  "rooms",
  "authority",
  "procgen",
  "critical",
  "large_coords",
  "streaming",
  "world_edits",
  "audio",
  "music",
  "coop",
  "examples",
  "crossbrowser",
  "mobile",
  "frame_budget",
  "load_budget",
  "device_loss",
  "flash_limiter",
  "accessibility",
  "memory",
  "look_targets",
  "look_load",
  "render_nodes",
  "grass_bend",
];

/** Every CI e2e shard, in matrix order. */
export const CI_SHARDS: readonly CiShard[] = [
  ...visualShards,
  {
    name: "visual-smoke",
    tier: "pr",
    only: ["visual"],
    visualCases: VISUAL_SMOKE_CASES,
    why: "ADR 0136: five reference QA-04 cases (VISUAL_SMOKE_CASES); pr: the reference Levels " +
      "open in seconds, so a pull request still compares pixels with the baselines",
  },
  {
    name: "look-meadow",
    tier: "full",
    only: ["look_targets"],
    levels: "lookMeadow",
    why: "M21 §20.2: one Look Target per shard: warm-up play, every Quality and render nodes; " +
      "full: minutes of SwiftShader compiles",
  },
  {
    name: "look-glade-low",
    tier: "full",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "low,medium",
    why:
      "M21 §20.2: the Glade's Qualities in three shards, each under 8 minutes; full: slow cold " +
      "opens",
  },
  {
    name: "look-glade-high",
    tier: "full",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "high",
    why: "M21 §20.2: the Glade at high with its warm-up play; full: slow cold opens",
  },
  {
    name: "look-glade-ultra",
    tier: "full",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "ultra",
    why: "M21 §20.2: the Glade at ultra; full: slow cold opens",
  },
  {
    name: "look-village",
    tier: "full",
    only: ["look_targets"],
    levels: "lookVillage",
    why: "M21 §20.2: one Look Target per shard; full: slow cold opens",
  },
  {
    name: "look-desert",
    tier: "full",
    only: ["look_targets"],
    levels: "lookDesert",
    why: "M21 §20.2: one Look Target per shard; full: slow cold opens",
  },
  {
    name: "look-load",
    tier: "full",
    only: ["look_load"],
    why: "M21 §20.2: the Look Targets' loads; full: three cold loads per Level, runner-bound",
  },
  {
    name: "style-to-storybook",
    tier: "full",
    only: ["style_transition_to_storybook"],
    why: "M03: one style transition per shard; full: visual-smoke covers both styles on PRs",
  },
  {
    name: "style-to-diorama",
    tier: "full",
    only: ["style_transition_to_diorama"],
    why: "M03: one style transition per shard; full: visual-smoke covers both styles on PRs",
  },
  {
    name: "style-from-blend",
    tier: "full",
    only: ["style_transition_from_blend"],
    why: "M03: one style transition per shard; full: visual-smoke covers a blend on PRs",
  },
  {
    name: "capture-hello-quality",
    tier: "pr",
    only: ["capture", "hello", "quality", "fonts"],
    why: "M01-M03 smoke files and M22 §21.2 fonts.e2e.ts; pr: the sandbox's first Frame without " +
      "console errors, input, capture, a Quality switch and the vendored fonts, in about two minutes",
  },
  {
    name: "platformer",
    tier: "full",
    only: ["platformer"],
    why: "M02 platformer run; full: physics feel is headless-tested",
  },
  {
    name: "assets",
    tier: "full",
    only: ["assets"],
    why: "M04 §17.8: assets.e2e.ts on its own; full: the asset pipeline is headless-tested",
  },
  {
    name: "ui",
    tier: "full",
    only: ["ui", "dev_server", "screens_focus"],
    why: "M05 §19.8: ui.e2e.ts and the dev server's dependency scan, M22 §21.2: Screens by one " +
      "device at a time; full: the demo covers Screens on PRs",
  },
  {
    name: "server",
    tier: "full",
    only: ["server"],
    dotnet: true,
    why: "M06 §16.3: server.e2e.ts starts the DevHost and its own Vite dev server; full: rooms " +
      "covers the DevHost on PRs",
  },
  {
    name: "editor",
    tier: "pr",
    only: ["editor"],
    skip: ["editor_server"],
    why: "M08 §21.3: editor.e2e.ts (preview) and editor_dev.e2e.ts (Vite dev); pr: the editor " +
      "needs the DOM and takes about a minute",
  },
  {
    name: "editor-server",
    tier: "full",
    only: ["editor_server"],
    dotnet: true,
    why: "M08 §21.3: editor_server.e2e.ts (DevHost, about 6.5 min) on its own; full: too slow " +
      "for the smoke set",
  },
  {
    name: "rooms",
    tier: "pr",
    only: ["rooms"],
    dotnet: true,
    why: "M09 §15.3: the DevHost and two browser contexts in one Room; pr: the real socket, in " +
      "about a minute",
  },
  {
    name: "authority",
    tier: "full",
    only: ["authority"],
    dotnet: true,
    why: "M10 §16.3: restarts the DevHost under two pages of one Room; full: RoomFixture tests " +
      "the rules headless",
  },
  {
    name: "procgen",
    tier: "full",
    only: ["procgen"],
    why: "M11 §16: village long tasks, grass draw calls, Kit painting; full: slow generation",
  },
  {
    name: "critical",
    tier: "full",
    only: ["critical"],
    dotnet: true,
    why: "M12 §15.3: the DevHost and two pages of one Room; full: Golden Hashes gate the " +
      "Generators headless",
  },
  {
    name: "large-coords",
    tier: "full",
    only: ["large_coords"],
    dotnet: true,
    why: "M13 §17: QA-18 large coordinates; full: a long Open World flight",
  },
  {
    name: "streaming",
    tier: "full",
    only: ["streaming"],
    dotnet: true,
    why: "M13 §17: Chunk streaming; full: a long Open World flight",
  },
  {
    name: "world-edits",
    tier: "full",
    only: ["world_edits"],
    dotnet: true,
    why: "M13 §17: Edit Layer ops; full: the ops are headless-tested",
  },
  {
    name: "audio",
    tier: "full",
    only: ["audio"],
    why: "M14 §19.3: audio.e2e.ts and the 60 s heap check in the sound garden; full: a 60 s run",
  },
  {
    name: "music",
    tier: "full",
    only: ["music"],
    why: "M15 §14.3: the music box; full: beat timing depends on the runner",
  },
  {
    name: "coop",
    tier: "full",
    only: ["coop"],
    why: "M20 §13.2: two fake pads in the co-op yard; full: Local Players are headless-tested",
  },
  {
    name: "examples",
    tier: "full",
    only: ["examples"],
    why: "M16 §21: every Gameplay Kit example; full: the Kit is headless-tested",
  },
  {
    name: "firefox",
    tier: "full",
    only: ["crossbrowser"],
    browser: "firefox",
    why: "M18 §17: crossbrowser.e2e.ts in Firefox (headed under xvfb-run: Mesa's GLX); full: " +
      "a browser variant",
  },
  {
    name: "webkit",
    tier: "full",
    only: ["crossbrowser"],
    browser: "webkit",
    why: "M18 §17: crossbrowser.e2e.ts in WebKit; full: a browser variant",
  },
  {
    name: "webgl2",
    tier: "full",
    only: ["crossbrowser"],
    forceWebgl2: true,
    why: "M18 §17: crossbrowser.e2e.ts in Chromium with forced WebGL2; full: a renderer variant",
  },
  {
    name: "render-nodes",
    tier: "full",
    only: ["render_nodes"],
    forceWebgl2: true,
    why: "M21 §20.2: the forced-WebGL2 render node Frames of the other Levels; full: slow " +
      "compiles",
  },
  {
    name: "mobile",
    tier: "full",
    only: ["mobile"],
    why: "M18 §17: mobile.e2e.ts; full: a device variant",
  },
  {
    name: "perf-e2e",
    tier: "full",
    only: ["load_budget", "device_loss", "flash_limiter", "accessibility"],
    why: "M18 §17: load, device loss, flash and accessibility; full: load and flash timing " +
      "depend on the runner",
  },
  {
    name: "grass-bend",
    tier: "full",
    only: ["grass_bend"],
    why: "M21 §12, §20.2: the grass bend opens lookGlade cold at high; full: a slow cold open",
  },
  ...frameBudgetShards,
  {
    name: "memory-desktop",
    tier: "full",
    only: ["memory"],
    memoryBrowser: "desktop",
    dotnet: true,
    why: "M18 §17: deno task soak with a desktop browser session; full: a 2-minute soak",
  },
  {
    name: "memory-mobile",
    tier: "full",
    only: ["memory"],
    memoryBrowser: "mobile",
    dotnet: true,
    why: "M18 §17: deno task soak with a mobile browser session; full: a 2-minute soak",
  },
  {
    name: "demo",
    tier: "pr",
    only: ["demo"],
    why: "M02-M05: the demo's title, route, HUD, pause menu and axe check; pr: the example Game " +
      "Developers copy, in about two minutes",
  },
  {
    name: "rest",
    tier: "full",
    only: [],
    skip: REST_SKIPS,
    why: "every e2e file no named shard runs; full: no smoke file is left in it",
  },
];

/** A shard as a matrix entry: every field a string (empty when absent) for simple expressions. */
export interface PlannedShard {
  readonly name: string;
  /** The shard's {@link ShardTier}. */
  readonly tier: ShardTier;
  readonly only: string;
  readonly skip: string;
  readonly visual: string;
  /** `TOYART_VISUAL_CASES`: comma-separated QA-04 case ids, empty for every case of the shard. */
  readonly visualCases: string;
  readonly levels: string;
  readonly qualities: string;
  readonly browser: string;
  readonly forceWebgl2: string;
  readonly headed: string;
  readonly frameBudget: string;
  readonly memoryBrowser: string;
  readonly dotnet: string;
  /** `TOYART_E2E_RENDERER`: `swiftshader` on every Chromium shard (ADR 0130, ADR 0133). */
  readonly renderer: string;
}

/** The matrix entry of a shard. */
export function plannedShard(shard: CiShard): PlannedShard {
  const browser = shard.browser ?? "chromium";
  return {
    name: shard.name,
    tier: shard.tier,
    only: shard.only.join(","),
    skip: (shard.skip ?? []).join(","),
    visual: shard.visual ?? "",
    visualCases: (shard.visualCases ?? []).join(","),
    levels: shard.levels ?? "",
    qualities: shard.qualities ?? "",
    browser,
    forceWebgl2: shard.forceWebgl2 ? "1" : "",
    // M18 §0.1: headless Firefox finds no GL on the runner; headed under xvfb-run it gets Mesa's GLX.
    headed: browser === "firefox" ? "1" : "",
    frameBudget: shard.frameBudget ?? "",
    memoryBrowser: shard.memoryBrowser ?? "",
    dotnet: shard.dotnet ? "1" : "",
    renderer: browser === "chromium" ? "swiftshader" : "",
  };
}

/**
 * The shards to run: all when `selection` (comma-separated names) is empty, else exactly the named
 * ones, in table order ({@link plannedShard}). Throws on an unknown name.
 */
export function planShards(selection: string | undefined): PlannedShard[] {
  const names = (selection ?? "").split(",").map((name) => name.trim()).filter((n) => n !== "");
  const unknown = names.filter((name) => !CI_SHARDS.some((shard) => shard.name === name));
  if (unknown.length > 0) {
    throw new Error(
      `unknown e2e shard(s) ${unknown.join(", ")}; known: ${
        CI_SHARDS.map((s) => s.name).join(", ")
      }`,
    );
  }
  return CI_SHARDS.filter((shard) => names.length === 0 || names.includes(shard.name))
    .map((shard) => plannedShard(shard));
}

/** The event name of a pull request run (`github.event_name`). */
export const PULL_REQUEST_EVENT = "pull_request";

/**
 * The tier a run of `event` (`github.event_name`) plans (ADR 0136): `pr` for a pull request (only
 * the smoke set), `full` for everything else (pushes to `main`, the nightly `schedule`,
 * `workflow_dispatch`, and a local run without an event).
 */
export function tierOfEvent(event: string | undefined): ShardTier {
  return (event ?? "").trim() === PULL_REQUEST_EVENT ? "pr" : "full";
}

/** The shards a run of `tier` plans: the `pr` shards for `pr`, every shard for `full`. */
export function shardsOfTier(shards: readonly PlannedShard[], tier: ShardTier): PlannedShard[] {
  return shards.filter((shard) => tier === "full" || shard.tier === "pr");
}

// The `E2E plan` job (ci_plan.ts, M24 §8). The plan reads the Shard Path Table, which reads this
// table: it is loaded without a top-level await, so this module finishes evaluating first.
if (import.meta.main) {
  import("./ci_plan.ts").then((plan) => plan.runE2ePlan()).catch((error) => {
    console.error(error);
    Deno.exit(1);
  });
}
