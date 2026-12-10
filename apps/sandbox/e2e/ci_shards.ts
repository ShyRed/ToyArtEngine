/**
 * The e2e shards of CI (ADR 0130): the `e2e` job of `.github/workflows/ci.yml` runs one job per
 * shard, its matrix planned by the `e2e-plan` job from this table (`deno run ...
 * apps/sandbox/e2e/ci_shards.ts`, which runs `ci_plan.ts`); a pull request runs only the shards
 * its changed paths select (`ci_paths.ts`, M24 §8). A `workflow_dispatch` run
 * can plan only some shards (`CI_SHARDS`, comma-separated names), which is how one shard is rerun
 * on its own. `e2e_shards_test.ts` checks that every e2e file and every QA-04 case runs in exactly
 * one shard (the series noted there excepted).
 *
 * Every job stays under 10 minutes (M04 §17.8): a file that nears it gets its own shard.
 *
 * @module
 */

/** One shard of the CI e2e matrix. */
export interface CiShard {
  readonly name: string;
  /** `TOYART_E2E_ONLY`: e2e file name prefixes this shard runs (all when empty). */
  readonly only: readonly string[];
  /** `TOYART_E2E_SKIP`: e2e file name prefixes this shard leaves out. */
  readonly skip?: readonly string[];
  /** `TOYART_VISUAL_SHARD`: the QA-04 cases of this job (`index/count`, `visual_shards.ts`). */
  readonly visual?: string;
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
  /** `TOYART_E2E_RENDERER` of a Chromium shard; SwiftShader when absent (ADR 0130). */
  readonly renderer?: "llvmpipe";
  /** Reported by the CI gate, never failing it (a trial). Its job name starts with `E2E (llvmpipe-`. */
  readonly advisory?: boolean;
  /** Why the shard exists, for people reading the table. */
  readonly why: string;
}

/**
 * The number of QA-04 visual shards (M21 §20.2; 12 since M24 §7.2): the cases balanced by their
 * measured seconds (`shard_weights.json`) so every shard's `deno task e2e` stays under 6.5 minutes
 * (TUNED) and its job under `SHARD_LIMIT_MINUTES` (`tools/ci/shard_durations.ts`).
 */
export const VISUAL_SHARD_COUNT = 12;

const visualShards: CiShard[] = Array.from({ length: VISUAL_SHARD_COUNT }, (_, index) => ({
  name: `visual-${index + 1}`,
  only: ["visual"],
  visual: `${index + 1}/${VISUAL_SHARD_COUNT}`,
  why: "QA-04 cases balanced by measured time (shard_weights.json); a series stays in one shard",
}));

/** The number of frame budget shards (6 since M24 §7.2), balanced by `shard_weights.json`. */
export const FRAME_BUDGET_SHARD_COUNT = 6;

const frameBudgetShards: CiShard[] = Array.from(
  { length: FRAME_BUDGET_SHARD_COUNT },
  (_, index) => ({
    name: `frame-budget-${index + 1}`,
    only: ["frame_budget"],
    frameBudget: `${index + 1}/${FRAME_BUDGET_SHARD_COUNT}`,
    why: "frame_budget.e2e.ts opens nineteen fresh pages whose SwiftShader compiles take up to " +
      "about two minutes each: a sixth of its cases' measured time per shard (shard_weights.json)",
  }),
);

/** The prefixes every named shard runs; the `rest` shard skips them all. */
const REST_SKIPS = [
  "visual",
  "style_transition",
  "capture",
  "hello",
  "quality",
  "platformer",
  "assets",
  "ui",
  "dev_server",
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
    name: "look-meadow",
    only: ["look_targets"],
    levels: "lookMeadow",
    why: "M21 §20.2: one Look Target per shard: warm-up play, every Quality and render nodes",
  },
  {
    name: "look-glade-low",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "low,medium",
    why: "M21 §20.2: the Glade's Qualities in three shards, each under 8 minutes",
  },
  {
    name: "look-glade-high",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "high",
    why: "M21 §20.2: the Glade at high with its warm-up play",
  },
  {
    name: "look-glade-ultra",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "ultra",
    why: "M21 §20.2: the Glade at ultra",
  },
  {
    name: "look-village",
    only: ["look_targets"],
    levels: "lookVillage",
    why: "M21 §20.2: one Look Target per shard",
  },
  {
    name: "look-desert",
    only: ["look_targets"],
    levels: "lookDesert",
    why: "M21 §20.2: one Look Target per shard",
  },
  { name: "look-load", only: ["look_load"], why: "M21 §20.2: the Look Targets' loads" },
  {
    name: "style-to-storybook",
    only: ["style_transition_to_storybook"],
    why: "M03: one style transition per shard",
  },
  {
    name: "style-to-diorama",
    only: ["style_transition_to_diorama"],
    why: "M03: one style transition per shard",
  },
  {
    name: "style-from-blend",
    only: ["style_transition_from_blend"],
    why: "M03: one style transition per shard",
  },
  {
    name: "capture-hello-quality",
    only: ["capture", "hello", "quality"],
    why: "M01-M03 smoke files",
  },
  { name: "platformer", only: ["platformer"], why: "M02 platformer run" },
  { name: "assets", only: ["assets"], why: "M04 §17.8: assets.e2e.ts on its own" },
  {
    name: "ui",
    only: ["ui", "dev_server"],
    why: "M05 §19.8: ui.e2e.ts and the dev server's dependency scan",
  },
  {
    name: "server",
    only: ["server"],
    dotnet: true,
    why: "M06 §16.3: server.e2e.ts starts the DevHost and its own Vite dev server",
  },
  {
    name: "editor",
    only: ["editor"],
    skip: ["editor_server"],
    why: "M08 §21.3: editor.e2e.ts (preview) and editor_dev.e2e.ts (Vite dev)",
  },
  {
    name: "editor-server",
    only: ["editor_server"],
    dotnet: true,
    why: "M08 §21.3: editor_server.e2e.ts (DevHost, about 6.5 min) on its own",
  },
  {
    name: "rooms",
    only: ["rooms"],
    dotnet: true,
    why: "M09 §15.3: the DevHost and two browser contexts in one Room",
  },
  {
    name: "authority",
    only: ["authority"],
    dotnet: true,
    why: "M10 §16.3: restarts the DevHost under two pages of one Room",
  },
  {
    name: "procgen",
    only: ["procgen"],
    why: "M11 §16: village long tasks, grass draw calls, Kit painting",
  },
  {
    name: "critical",
    only: ["critical"],
    dotnet: true,
    why: "M12 §15.3: the DevHost and two pages of one Room",
  },
  {
    name: "large-coords",
    only: ["large_coords"],
    dotnet: true,
    why: "M13 §17: QA-18 large coordinates",
  },
  { name: "streaming", only: ["streaming"], dotnet: true, why: "M13 §17: Chunk streaming" },
  { name: "world-edits", only: ["world_edits"], dotnet: true, why: "M13 §17: Edit Layer ops" },
  {
    name: "audio",
    only: ["audio"],
    why: "M14 §19.3: audio.e2e.ts and the 60 s heap check in the sound garden",
  },
  { name: "music", only: ["music"], why: "M15 §14.3: the music box" },
  { name: "coop", only: ["coop"], why: "M20 §13.2: two fake pads in the co-op yard" },
  { name: "examples", only: ["examples"], why: "M16 §21: every Gameplay Kit example" },
  {
    name: "firefox",
    only: ["crossbrowser"],
    browser: "firefox",
    why: "M18 §17: crossbrowser.e2e.ts in Firefox (headed under xvfb-run: Mesa's GLX)",
  },
  {
    name: "webkit",
    only: ["crossbrowser"],
    browser: "webkit",
    why: "M18 §17: crossbrowser.e2e.ts in WebKit",
  },
  {
    name: "webgl2",
    only: ["crossbrowser"],
    forceWebgl2: true,
    why: "M18 §17: crossbrowser.e2e.ts in Chromium with forced WebGL2",
  },
  {
    name: "render-nodes",
    only: ["render_nodes"],
    forceWebgl2: true,
    why: "M21 §20.2: the forced-WebGL2 render node Frames of the other Levels",
  },
  { name: "mobile", only: ["mobile"], why: "M18 §17: mobile.e2e.ts" },
  {
    name: "perf-e2e",
    only: ["load_budget", "device_loss", "flash_limiter", "accessibility"],
    why: "M18 §17: load, device loss, flash and accessibility",
  },
  {
    name: "grass-bend",
    only: ["grass_bend"],
    why: "M21 §12, §20.2: the grass bend opens lookGlade cold at high",
  },
  ...frameBudgetShards,
  {
    name: "memory-desktop",
    only: ["memory"],
    memoryBrowser: "desktop",
    dotnet: true,
    why: "M18 §17: deno task soak with a desktop browser session",
  },
  {
    name: "memory-mobile",
    only: ["memory"],
    memoryBrowser: "mobile",
    dotnet: true,
    why: "M18 §17: deno task soak with a mobile browser session",
  },
  { name: "rest", only: [], skip: REST_SKIPS, why: "every e2e file no named shard runs" },
  {
    name: "llvmpipe-look-glade-high",
    only: ["look_targets"],
    levels: "lookGlade",
    qualities: "high",
    renderer: "llvmpipe",
    advisory: true,
    why: "ADR 0130 trial: look-glade-high on Mesa llvmpipe instead of SwiftShader, to compare " +
      "shader compile and Frame times; never fails the CI gate",
  },
];

/** A shard as a matrix entry: every field a string (empty when absent) for simple expressions. */
export interface PlannedShard {
  readonly name: string;
  readonly only: string;
  readonly skip: string;
  readonly visual: string;
  readonly levels: string;
  readonly qualities: string;
  readonly browser: string;
  readonly forceWebgl2: string;
  readonly headed: string;
  readonly frameBudget: string;
  readonly memoryBrowser: string;
  readonly dotnet: string;
  readonly renderer: string;
}

/**
 * The WebGL2 renderer of every Chromium shard of a run (M24 §7.4, ADR 0133): `swiftshader` (the
 * default), or `llvmpipe` from the `renderer` input of a `workflow_dispatch` run.
 */
export type CiRenderer = "swiftshader" | "llvmpipe";

/** `CI_RENDERER` (the dispatch input) as a {@link CiRenderer}; empty or unset is `swiftshader`. */
export function parseCiRenderer(value: string | undefined): CiRenderer {
  const renderer = (value ?? "").trim();
  if (renderer === "" || renderer === "swiftshader") return "swiftshader";
  if (renderer === "llvmpipe") return "llvmpipe";
  throw new Error(`CI_RENDERER="${value}" must be "swiftshader", "llvmpipe" or empty`);
}

/**
 * The matrix entry of a shard. With `renderer` `llvmpipe` every Chromium shard runs on llvmpipe
 * (M24 §7.4); with the default each keeps its own (SwiftShader, or the llvmpipe trial).
 */
export function plannedShard(shard: CiShard, renderer: CiRenderer = "swiftshader"): PlannedShard {
  const browser = shard.browser ?? "chromium";
  return {
    name: shard.name,
    only: shard.only.join(","),
    skip: (shard.skip ?? []).join(","),
    visual: shard.visual ?? "",
    levels: shard.levels ?? "",
    qualities: shard.qualities ?? "",
    browser,
    forceWebgl2: shard.forceWebgl2 ? "1" : "",
    // M18 §0.1: headless Firefox finds no GL on the runner; headed under xvfb-run it gets Mesa's GLX.
    headed: browser === "firefox" ? "1" : "",
    frameBudget: shard.frameBudget ?? "",
    memoryBrowser: shard.memoryBrowser ?? "",
    dotnet: shard.dotnet ? "1" : "",
    renderer: browser !== "chromium"
      ? ""
      : renderer === "llvmpipe"
      ? "llvmpipe"
      : shard.renderer ?? "swiftshader",
  };
}

/**
 * The shards to run: all when `selection` (comma-separated names) is empty, else exactly the named
 * ones, in table order, each on `renderer` ({@link plannedShard}). Throws on an unknown name.
 */
export function planShards(
  selection: string | undefined,
  renderer: CiRenderer = "swiftshader",
): PlannedShard[] {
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
    .map((shard) => plannedShard(shard, renderer));
}

// The `E2E plan` job (ci_plan.ts, M24 §8). The plan reads the Shard Path Table, which reads this
// table: it is loaded without a top-level await, so this module finishes evaluating first.
if (import.meta.main) {
  import("./ci_plan.ts").then((plan) => plan.runE2ePlan()).catch((error) => {
    console.error(error);
    Deno.exit(1);
  });
}
