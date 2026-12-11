/**
 * The e2e file filter of `serve_and_test.ts` and the CI shards that use it: every `*.e2e.ts` file
 * of the sandbox, the demo and the examples app runs in exactly one shard of the `e2e` job in
 * `.github/workflows/ci.yml` (and every QA-04 case in exactly one of the visual shards), so adding
 * an e2e file or a manifest case can never drop it from CI.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import {
  appsToServe,
  e2eFiles,
  isSelfServed,
  matchesFilter,
  parsePrefixes,
  SELF_SERVED_E2E,
  SERVED_APPS,
} from "./serve_and_test.ts";
import { parseVisualShard, type VisualShard } from "./visual_runner.ts";
import { shardVisualCases } from "./visual_shards.ts";
import { FRAME_BUDGET_CASES, frameBudgetCases } from "./frame_budget_cases.ts";
import {
  inLevelShard,
  inQualityShard,
  type LevelShard,
  lookLevelPlan,
  parseLevelShard,
} from "./level_shard.ts";
import { LOOK_LEVELS, LOOK_QUALITIES } from "./look_levels.ts";
import { M21_RENDER_NODES } from "./render_nodes_list.ts";
import {
  CI_SHARDS,
  FRAME_BUDGET_SHARD_COUNT,
  plannedShard,
  planShards,
  shardsOfTier,
  tierOfEvent,
  VISUAL_SHARD_COUNT,
  VISUAL_SMOKE_CASES,
} from "./ci_shards.ts";
import { frameBudgetWeightKey } from "./frame_budget_shards.ts";
import { caseWeight, hasCaseWeight, SHARD_WEIGHTS } from "./shard_weights.ts";

Deno.test("parsePrefixes splits a comma list and treats empty as unset", () => {
  assertEquals(parsePrefixes(undefined), undefined);
  assertEquals(parsePrefixes(""), undefined);
  assertEquals(parsePrefixes(" , "), undefined);
  assertEquals(parsePrefixes("visual"), ["visual"]);
  assertEquals(parsePrefixes("style_transition, split_view"), ["style_transition", "split_view"]);
});

Deno.test("matchesFilter applies only and skip by file name prefix", () => {
  assert(matchesFilter("hello.e2e.ts", {}));
  assert(matchesFilter("visual.e2e.ts", { only: ["visual"] }));
  assert(!matchesFilter("hello.e2e.ts", { only: ["visual", "capture"] }));
  assert(matchesFilter("capture.e2e.ts", { only: ["visual", "capture"] }));
  assert(!matchesFilter("visual.e2e.ts", { skip: ["visual"] }));
  assert(!matchesFilter("visual.e2e.ts", { only: ["visual"], skip: ["visual"] }));
  assert(matchesFilter("hello.e2e.ts", { only: [], skip: [] }));
});

/** One shard of the CI e2e matrix, parsed the way the e2e runner reads its variables. */
interface CiShardFilter {
  readonly name: string;
  readonly only?: string[];
  readonly skip?: string[];
  readonly visual: VisualShard | null;
  /** M21 §20.2: `TOYART_E2E_LEVELS` / `TOYART_E2E_QUALITIES` of the shard (`level_shard.ts`). */
  readonly levelShard: LevelShard;
}

/** The planned matrix entries of `ci_shards.ts` (ADR 0130) as the runner reads them. */
function ciShards(): CiShardFilter[] {
  return CI_SHARDS.map((shard) => plannedShard(shard)).map((shard) => ({
    name: shard.name,
    only: parsePrefixes(shard.only),
    skip: parsePrefixes(shard.skip),
    visual: parseVisualShard(shard.visual || undefined),
    levelShard: parseLevelShard(shard.levels || undefined, shard.qualities || undefined),
  }));
}

/** `.github/workflows/ci.yml`. */
function readCi(): Promise<string> {
  return Deno.readTextFile(new URL("../../../.github/workflows/ci.yml", import.meta.url));
}

/**
 * The shard sets up .NET (its e2e files run the DevHost): `dotnet` in `ci_shards.ts`, which the
 * e2e job's setup-dotnet step reads.
 */
async function assertDotnetShard(name: string): Promise<void> {
  assertEquals(planShards(name)[0].dotnet, "1", `${name} sets up .NET`);
  assert(
    /- uses: actions\/setup-dotnet@v\d+\s+if: matrix\.shard\.dotnet == '1'/.test(await readCi()),
    "the e2e job sets up .NET for the shards that ask for it",
  );
}

const VISUAL_FILE = "apps/sandbox/e2e/visual.e2e.ts";
/** ADR 0136: the pull request smoke shard that runs a few QA-04 cases of the visual file. */
const VISUAL_SMOKE_SHARD = "visual-smoke";

/** M18 §17: the cross-browser file runs once per browser shard. */
const CROSSBROWSER_FILE = "apps/sandbox/e2e/crossbrowser.e2e.ts";
const CROSSBROWSER_SHARDS = ["firefox", "webkit", "webgl2"];
/** M18 §17: the memory file runs once per browser session (TOYART_E2E_MEMORY_BROWSER). */
const MEMORY_FILE = "apps/sandbox/e2e/memory.e2e.ts";
const MEMORY_SHARDS = ["memory-desktop", "memory-mobile"];
/** M18 §17, M24 §7.2: the frame budget file runs a share of its cases per shard (TOYART_E2E_FRAME_BUDGET_SHARD). */
const FRAME_BUDGET_FILE = "apps/sandbox/e2e/frame_budget.e2e.ts";
const FRAME_BUDGET_SHARDS = Array.from(
  { length: FRAME_BUDGET_SHARD_COUNT },
  (_, index) => `frame-budget-${index + 1}`,
);
/**
 * M21 §20.2: the Look Target spec runs one Level (and, for the Glade, some Qualities) per shard
 * (`level_shard.ts`): file → the prefix of its shard names.
 */
const LEVEL_SHARDED = new Map([
  ["apps/sandbox/e2e/look_targets.e2e.ts", "look-"],
]);

Deno.test("every e2e file runs in exactly one CI shard (visual and crossbrowser once per their shards)", async () => {
  const shards = ciShards();
  assert(shards.length >= 2, `found ${shards.length} shards in ci.yml`);
  const runs = new Map<string, string[]>();
  for (const app of SERVED_APPS) {
    for (const file of await e2eFiles(app)) runs.set(file, []);
    for (const shard of shards) {
      for (const file of await e2eFiles(app, shard)) runs.get(file)!.push(shard.name);
    }
  }
  assert(runs.size > 0, "no e2e files found");
  const visualShardNames = shards.filter((shard) => shard.visual !== null).map((s) => s.name);
  for (const [file, shardNames] of runs) {
    if (file === VISUAL_FILE && visualShardNames.length > 0) {
      assertEquals(
        shardNames,
        [...visualShardNames, VISUAL_SMOKE_SHARD],
        `${file} runs exactly in the visual shards and the visual smoke shard`,
      );
    } else if (file === CROSSBROWSER_FILE) {
      assertEquals(shardNames, CROSSBROWSER_SHARDS, `${file} runs once per browser shard`);
    } else if (file === MEMORY_FILE) {
      assertEquals(shardNames, MEMORY_SHARDS, `${file} runs once per browser session shard`);
    } else if (file === FRAME_BUDGET_FILE) {
      assertEquals(shardNames, FRAME_BUDGET_SHARDS, `${file} runs once per frame budget shard`);
    } else if (LEVEL_SHARDED.has(file)) {
      const prefix = LEVEL_SHARDED.get(file)!;
      assert(shardNames.length > 1, `${file} runs in several Level shards`);
      for (const name of shardNames) assert(name.startsWith(prefix), `${file} runs in ${name}`);
    } else {
      assertEquals(shardNames.length, 1, `${file} runs in shards ${JSON.stringify(shardNames)}`);
    }
  }
});

Deno.test("M18 §17: every frame budget case runs in exactly one frame-budget shard", () => {
  const shards = FRAME_BUDGET_SHARDS.map((name, index) => {
    const value = `${index + 1}/${FRAME_BUDGET_SHARDS.length}`;
    const planned = planShards(name)[0];
    assertEquals(planned.frameBudget, value, `${name} sets TOYART_E2E_FRAME_BUDGET_SHARD=${value}`);
    return frameBudgetCases(value);
  });
  assertEquals(
    shards.flat().map((item) => JSON.stringify(item)).sort(),
    FRAME_BUDGET_CASES.map((item) => JSON.stringify(item)).sort(),
  );
  assertEquals(frameBudgetCases(undefined), [...FRAME_BUDGET_CASES]);
});

Deno.test("every QA-04 case runs in exactly one visual shard of CI", async () => {
  const manifest = await readVisualManifest(
    new URL("../baselines/manifest.json", import.meta.url),
  );
  const visualShards = (ciShards()).filter((shard) => shard.visual !== null);
  if (visualShards.length === 0) return; // one job runs every case
  const counts = new Set(visualShards.map((shard) => shard.visual!.count));
  assertEquals(counts.size, 1, "all visual shards split by one count");
  const ids = visualShards.flatMap((shard) => shardVisualCases(manifest.cases, shard.visual))
    .map((item) => item.id).sort();
  assertEquals(ids, manifest.cases.map((item) => item.id).sort());
});

Deno.test("M04 §17.8: assets.e2e.ts has its own shard, and the rest shard skips it", () => {
  const shards = ciShards();
  const assets = shards.find((shard) => shard.name === "assets");
  assertEquals(assets?.only, ["assets"]);
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("assets"), `rest skips ${JSON.stringify(rest?.skip)}`);
  assert(matchesFilter("assets.e2e.ts", assets!), "assets.e2e.ts runs in the assets shard");
  assert(!matchesFilter("assets.e2e.ts", rest!), "and not in rest");
});

Deno.test("M05 §19.8: ui.e2e.ts and dev_server.e2e.ts run in the ui shard, and rest skips them", () => {
  const shards = ciShards();
  const ui = shards.find((shard) => shard.name === "ui");
  assertEquals(ui?.only, ["ui", "dev_server", "screens_focus"]);
  const rest = shards.find((shard) => shard.name === "rest");
  for (const file of ["ui.e2e.ts", "dev_server.e2e.ts", "screens_focus.e2e.ts"]) {
    const runIn = shards.filter((shard) => matchesFilter(file, shard)).map((shard) => shard.name);
    assertEquals(runIn, ["ui"], `${file} runs in ${JSON.stringify(runIn)}`);
  }
  assert(!matchesFilter("demo.e2e.ts", rest!), "rest skips demo.e2e.ts");
});

Deno.test("M22 §21.2: fonts.e2e.ts runs in the capture-hello-quality smoke shard only", () => {
  const shards = ciShards();
  const runIn = shards.filter((shard) => matchesFilter("fonts.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["capture-hello-quality"]);
});

Deno.test("ADR 0136: demo.e2e.ts runs in the demo shard only, from the preview build", async () => {
  const shards = ciShards();
  const runIn = shards.filter((shard) => matchesFilter("demo.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["demo"]);
  const demo = shards.find((shard) => shard.name === "demo")!;
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, demo)))).flat();
  assertEquals(files, ["apps/demo/e2e/demo.e2e.ts"]);
  assert(!isSelfServed("apps/demo/e2e/demo.e2e.ts"), "the demo's production build preview");
});

Deno.test("M06 §16.3: server.e2e.ts runs in the server shard only, and rest skips it", async () => {
  const shards = ciShards();
  const server = shards.find((shard) => shard.name === "server");
  assertEquals(server?.only, ["server"]);
  const runIn = shards.filter((shard) => matchesFilter("server.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["server"]);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, server!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/server.e2e.ts"]);
});

Deno.test("M06 §16.3: the server shard builds nothing; preview-served files still build", () => {
  assert(isSelfServed("apps/sandbox/e2e/server.e2e.ts"), "the DevHost and Vite are its own");
  assert(isSelfServed("assets.e2e.ts"));
  assert(isSelfServed("dev_server.e2e.ts"));
  assert(!isSelfServed("ui.e2e.ts"), "ui.e2e.ts reads the preview of the production build");
  assert(!isSelfServed("apps/sandbox/e2e/hello.e2e.ts"));
  for (const name of SELF_SERVED_E2E) assert(name.endsWith(".e2e.ts"), name);
});

Deno.test("M06 §16.3: the server shard sets up .NET (its e2e runs the DevHost)", async () => {
  await assertDotnetShard("server");
});

Deno.test("M08 §21.3: the editor e2e files run in the editor and editor-server shards only, and rest skips them", async () => {
  const shards = ciShards();
  const filesOf = async (name: string) => {
    const shard = shards.find((candidate) => candidate.name === name);
    assert(shard !== undefined, `a shard named ${name}`);
    return (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, shard)))).flat();
  };
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("editor"), `rest skips ${JSON.stringify(rest?.skip)}`);
  assertEquals(await filesOf("editor"), [
    "apps/sandbox/e2e/editor.e2e.ts",
    "apps/sandbox/e2e/editor_dev.e2e.ts",
  ]);
  // The DevHost test takes about 6.5 min on CI: its own shard keeps each job under 10 min.
  assertEquals(await filesOf("editor-server"), ["apps/sandbox/e2e/editor_server.e2e.ts"]);
});

Deno.test("M08 §21.3: editor_server and editor_dev serve themselves; editor.e2e.ts uses the preview", () => {
  assert(isSelfServed("apps/sandbox/e2e/editor_server.e2e.ts"), "the DevHost on a temp copy");
  assert(isSelfServed("apps/sandbox/e2e/editor_dev.e2e.ts"), "Vite dev on a temp copy");
  assert(!isSelfServed("apps/sandbox/e2e/editor.e2e.ts"), "the automation build's preview");
});

Deno.test("M08 §21.3: the editor-server shard sets up .NET (editor_server.e2e.ts runs the DevHost)", async () => {
  await assertDotnetShard("editor-server");
});

Deno.test("M05 §19.8, ADR 0136: every CI job has a timeout of 10 minutes; full e2e runs get 20", async () => {
  const workflow = await readCi();
  const jobs = workflow.match(/^\s+runs-on:/gm)?.length ?? 0;
  const timeouts = [...workflow.matchAll(/^\s+timeout-minutes: (.+)$/gm)].map((m) => m[1]);
  assert(jobs > 0, "no jobs found");
  assertEquals(timeouts.length, jobs, "one timeout per job");
  const e2eTimeout = "${{ github.event_name == 'pull_request' && 10 || 20 }}";
  assertEquals(timeouts.filter((value) => value === e2eTimeout).length, 1, "the e2e job's");
  assert(jobText(workflow, "e2e").includes(`timeout-minutes: ${e2eTimeout}`));
  const fixed = timeouts.filter((value) => value !== e2eTimeout).map(Number);
  assert(fixed.every((minutes) => Number.isInteger(minutes)), timeouts.join(", "));
  assertEquals(fixed.filter((minutes) => minutes > 10), []);
});

Deno.test("M09 §15.3: rooms.e2e.ts runs in the rooms shard only, serves itself and gets .NET", async () => {
  const shards = ciShards();
  const rooms = shards.find((shard) => shard.name === "rooms");
  assertEquals(rooms?.only, ["rooms"]);
  const runIn = shards.filter((shard) => matchesFilter("rooms.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["rooms"]);
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("rooms"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, rooms!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/rooms.e2e.ts"]);
  assert(isSelfServed("apps/sandbox/e2e/rooms.e2e.ts"), "the DevHost and Vite are its own");
  await assertDotnetShard("rooms");
});

Deno.test("M10 §16.3: authority.e2e.ts runs in the authority shard only, serves itself and gets .NET", async () => {
  const shards = ciShards();
  const authority = shards.find((shard) => shard.name === "authority");
  assertEquals(authority?.only, ["authority"]);
  const runIn = shards.filter((shard) => matchesFilter("authority.e2e.ts", shard)).map((s) =>
    s.name
  );
  assertEquals(runIn, ["authority"]);
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("authority"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, authority!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/authority.e2e.ts"]);
  assert(isSelfServed("apps/sandbox/e2e/authority.e2e.ts"), "the DevHost and Vite are its own");
  await assertDotnetShard("authority");
});

Deno.test("M11 §16: procgen.e2e.ts runs in the procgen shard only, and rest skips it", () => {
  const shards = ciShards();
  const procgen = shards.find((shard) => shard.name === "procgen");
  assertEquals(procgen?.only, ["procgen"]);
  const runIn = shards.filter((shard) => matchesFilter("procgen.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["procgen"]);
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("procgen"), `rest skips ${JSON.stringify(rest?.skip)}`);
});

Deno.test("M13 §17: the Open World e2e files run in their own shards, serve themselves and get .NET", async () => {
  const shards = ciShards();
  const rest = shards.find((shard) => shard.name === "rest");
  const openWorldShards = [
    ["large-coords", "large_coords"],
    ["streaming", "streaming"],
    ["world-edits", "world_edits"],
  ] as const;
  for (const [name, prefix] of openWorldShards) {
    const file = `${prefix}.e2e.ts`;
    const runIn = shards.filter((shard) => matchesFilter(file, shard)).map((s) => s.name);
    assertEquals(runIn, [name], file);
    assert(rest?.skip?.includes(prefix), `rest skips ${JSON.stringify(rest?.skip)}`);
    const shard = shards.find((entry) => entry.name === name)!;
    const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, shard)))).flat();
    assertEquals(files, [`apps/sandbox/e2e/${file}`]);
    assert(isSelfServed(file), `${file} starts the DevHost and Vite itself`);
    await assertDotnetShard(name);
  }
});

Deno.test("M14 §19.3: the audio e2e files run in the audio shard only, from the preview build", async () => {
  const shards = ciShards();
  const audio = shards.find((shard) => shard.name === "audio");
  assertEquals(audio?.only, ["audio"]);
  for (const file of ["audio.e2e.ts", "audio_heap.e2e.ts"]) {
    const runIn = shards.filter((shard) => matchesFilter(file, shard)).map((s) => s.name);
    assertEquals(runIn, ["audio"], file);
    assert(!isSelfServed(file), `${file} reads the preview of the automation build`);
  }
  assert(!matchesFilter("authority.e2e.ts", audio!), "the audio prefix does not take authority");
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("audio"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, audio!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/audio.e2e.ts", "apps/sandbox/e2e/audio_heap.e2e.ts"]);
});

Deno.test("M15 §14.3: music.e2e.ts runs in the music shard only, from the preview build", async () => {
  const shards = ciShards();
  const music = shards.find((shard) => shard.name === "music");
  assertEquals(music?.only, ["music"]);
  const runIn = shards.filter((shard) => matchesFilter("music.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["music"]);
  assert(!isSelfServed("music.e2e.ts"), "music.e2e.ts reads the preview of the automation build");
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("music"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, music!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/music.e2e.ts"]);
});

Deno.test("M20 §13.2: coop.e2e.ts runs in the coop shard only, from the preview build", async () => {
  const shards = ciShards();
  const coop = shards.find((shard) => shard.name === "coop");
  assertEquals(coop?.only, ["coop"]);
  const runIn = shards.filter((shard) => matchesFilter("coop.e2e.ts", shard)).map((s) => s.name);
  assertEquals(runIn, ["coop"]);
  assert(!isSelfServed("coop.e2e.ts"), "coop.e2e.ts reads the preview of the automation build");
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("coop"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, coop!)))).flat();
  assertEquals(files, ["apps/sandbox/e2e/coop.e2e.ts"]);
});

Deno.test("M16 §21: examples.e2e.ts runs in the examples shard only, from the preview build", async () => {
  const shards = ciShards();
  const examples = shards.find((shard) => shard.name === "examples");
  assertEquals(examples?.only, ["examples"]);
  const runIn = shards.filter((shard) => matchesFilter("examples.e2e.ts", shard)).map((s) =>
    s.name
  );
  assertEquals(runIn, ["examples"]);
  assert(!isSelfServed("examples.e2e.ts"), "examples.e2e.ts reads the preview of the build");
  const rest = shards.find((shard) => shard.name === "rest");
  assert(rest?.skip?.includes("examples"), `rest skips ${JSON.stringify(rest?.skip)}`);
  const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, examples!)))).flat();
  assertEquals(files, ["apps/examples/e2e/examples.e2e.ts"]);
});

Deno.test("M11 §14.1: deno task ci:static writes the procgen previews and the deno job uploads them", async () => {
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../../../deno.json", import.meta.url)),
  );
  const ci: string = config.tasks["ci:static"].command;
  assert(
    ci.includes("deno task procgen:preview --all --out apps/sandbox/e2e/out/procgen"),
    "deno task ci:static runs procgen:preview --all",
  );
  const workflow = await Deno.readTextFile(
    new URL("../../../.github/workflows/ci.yml", import.meta.url),
  );
  const upload =
    /if: always\(\)\s+uses: actions\/upload-artifact@v\d+\s+with:\s+name: procgen-previews\s+path: apps\/sandbox\/e2e\/out\/procgen\//;
  assert(upload.test(workflow), "the deno job uploads the folder as procgen-previews");
});

Deno.test("QA-18: a failed large-coords shard uploads the idle captures it saved", async () => {
  const workflow = await Deno.readTextFile(
    new URL("../../../.github/workflows/ci.yml", import.meta.url),
  );
  const upload =
    /if: failure\(\) && matrix\.shard\.name == 'large-coords'\s+uses: actions\/upload-artifact@v\d+\s+with:\s+name: large-coords-captures\s+path: apps\/sandbox\/e2e\/out\/large-coords\//;
  assert(upload.test(workflow), "the large-coords shard uploads out/large-coords/ on a failure");
  const test = await Deno.readTextFile(new URL("./large_coords.e2e.ts", import.meta.url));
  assert(test.includes(`new URL("./out/large-coords/", import.meta.url)`), "the e2e saves there");
});

Deno.test("M16: deno task ci is ci:static, the unit tests and e2e; CI runs them in separate jobs", async () => {
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../../../deno.json", import.meta.url)),
  );
  assertEquals(config.tasks.ci.command, "deno task ci:static && deno task test && deno task e2e");
  const staticChecks: string = config.tasks["ci:static"].command;
  assert(!/deno task test(?!:)/.test(staticChecks), "ci:static leaves the unit tests out");
  assert(!staticChecks.includes("deno task e2e"), "ci:static leaves e2e out");
  const workflow = await Deno.readTextFile(
    new URL("../../../.github/workflows/ci.yml", import.meta.url),
  );
  // ADR 0130: the deno job runs ci:static's commands as separate steps, in its order.
  const denoJob = workflow.slice(
    workflow.indexOf("\n  deno:\n"),
    workflow.indexOf("\n  e2e-plan:\n"),
  );
  const steps = [...denoJob.matchAll(/\n\s+run: (deno task [^\n]+)\n/g)].map((match) => match[1]);
  assertEquals(steps, staticChecks.split("&&").map((part) => part.trim()));
  assert(
    /\n\s+run: deno task test\n\s+env:\n\s+TOYART_SKIP_TEMPLATE_CLIENT_TESTS: "1"\n/.test(workflow),
    "the unit-tests job runs deno task test without the template clients",
  );
  assert(/\n\s+run: deno task test:templates\n/.test(workflow), "template-clients runs them");
});

/** `.github/workflows/<name>`. */
function readWorkflow(name: string): Promise<string> {
  return Deno.readTextFile(new URL(`../../../.github/workflows/${name}`, import.meta.url));
}

Deno.test("M18 §17: crossbrowser.e2e.ts runs in the firefox, webkit and webgl2 shards with their browser", async () => {
  const shards = ciShards();
  for (const name of CROSSBROWSER_SHARDS) {
    const shard = shards.find((entry) => entry.name === name);
    assertEquals(shard?.only, ["crossbrowser"], name);
    const files = (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, shard!)))).flat();
    assertEquals(files, [CROSSBROWSER_FILE]);
  }
  assert(!isSelfServed(CROSSBROWSER_FILE), "it reads the preview builds");
  const planned = (name: string) => planShards(name)[0];
  assertEquals(
    ["firefox", "webkit", "webgl2"].map((name) => planned(name).browser),
    ["firefox", "webkit", "chromium"],
  );
  assertEquals(planned("firefox").headed, "1", "Firefox runs headed under xvfb-run");
  assertEquals(
    ["webgl2", "render-nodes", "firefox"].map((name) => planned(name).forceWebgl2),
    ["1", "1", ""],
    "the webgl2 and render-nodes shards force WebGL2",
  );
  const workflow = (await readWorkflow("ci.yml")).replace(/\s+/g, " ");
  const browser = "${{ matrix.shard.browser }}";
  assert(workflow.includes(`TOYART_E2E_BROWSER: ${browser}`), "the shard picks the browser");
  assert(workflow.includes("TOYART_E2E_FORCE_WEBGL2: ${{ matrix.shard.forceWebgl2 }}"));
  assert(
    workflow.includes(`uses: ./.github/actions/install-playwright with: browsers: ${browser}`),
    "the e2e job installs the shard's browser",
  );
});

Deno.test("M18 §17: mobile, perf-e2e, frame-budget and memory shards; memory serves itself and gets .NET", async () => {
  const shards = ciShards();
  const filesOf = async (name: string) => {
    const shard = shards.find((entry) => entry.name === name);
    assert(shard !== undefined, `a shard named ${name}`);
    return (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, shard)))).flat();
  };
  assertEquals(await filesOf("mobile"), ["apps/sandbox/e2e/mobile.e2e.ts"]);
  assertEquals(await filesOf("perf-e2e"), [
    "apps/sandbox/e2e/accessibility.e2e.ts",
    "apps/sandbox/e2e/device_loss.e2e.ts",
    "apps/sandbox/e2e/flash_limiter.e2e.ts",
    "apps/sandbox/e2e/load_budget.e2e.ts",
  ]);
  for (const name of FRAME_BUDGET_SHARDS) {
    assertEquals(await filesOf(name), [FRAME_BUDGET_FILE]);
  }
  for (const name of MEMORY_SHARDS) {
    assertEquals(await filesOf(name), ["apps/sandbox/e2e/memory.e2e.ts"]);
  }
  assert(isSelfServed("memory.e2e.ts"), "deno task soak starts the DevHost");
  const rest = shards.find((shard) => shard.name === "rest")!;
  for (const prefix of ["crossbrowser", "mobile", "frame_budget", "memory", "accessibility"]) {
    assert(rest.skip?.includes(prefix), `rest skips ${prefix}`);
  }
  for (const [shard, browser] of [["memory-desktop", "desktop"], ["memory-mobile", "mobile"]]) {
    await assertDotnetShard(shard);
    assertEquals(
      planShards(shard)[0].memoryBrowser,
      browser,
      `${shard} runs the ${browser} session`,
    );
  }
  const workflow = await readWorkflow("ci.yml");
  assert(workflow.includes("TOYART_E2E_MEMORY_BROWSER: ${{ matrix.shard.memoryBrowser }}"));
});

Deno.test("M18 §19.3: the bench job uploads bench-results; soak-smoke runs 64 bots for 2 minutes", async () => {
  const workflow = await readWorkflow("ci.yml");
  assert(/\n {2}bench:\n/.test(workflow), "a bench job");
  assert(
    workflow.includes("deno task bench:check --artifact bench-results/bench.json"),
    "bench:check writes the artifact",
  );
  assert(
    /uses: actions\/upload-artifact@v\d+\s+with:\s+name: bench-results\s+path: bench-results\//
      .test(workflow),
    "the bench job uploads bench-results",
  );
  assert(/\n {2}soak-smoke:\n/.test(workflow), "a soak-smoke job");
  assert(workflow.includes("run: deno task soak --bots 64 --minutes 2"), "64 bots, 2 minutes");
  const action = await Deno.readTextFile(
    new URL("../../../.github/actions/install-playwright/action.yml", import.meta.url),
  );
  assert(/inputs:\s+browsers:[\s\S]*?default: chromium/.test(action), "browsers input, chromium");
});

Deno.test("M18 §15.3: ci:static runs perf:check right after build and check:bundle", async () => {
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../../../deno.json", import.meta.url)),
  );
  const staticChecks: string = config.tasks["ci:static"].command;
  assert(
    staticChecks.endsWith("deno task build && deno task check:bundle && deno task perf:check"),
    staticChecks,
  );
  for (const task of ["bench:check", "bench:accept", "bench:server", "perf:accept", "soak"]) {
    assert(config.tasks[task] !== undefined, `task ${task}`);
  }
});

Deno.test("M18 §17: sandbox specs that open the demo get the demo built and served", async () => {
  const names = async (only: string) =>
    appsToServe(
      await Promise.all(
        SERVED_APPS.map(async (app) => ({ app, files: await e2eFiles(app, { only: [only] }) })),
      ),
    ).map((app) => app.name);
  assertEquals(await names("crossbrowser"), ["sandbox", "demo"]);
  assertEquals(await names("load_budget"), ["sandbox", "demo"]);
  assertEquals(await names("frame_budget"), ["sandbox", "demo"], "M23 §3.1: the demo cases");
  assertEquals(await names("hello"), ["sandbox"]);
  assertEquals(await names("server"), []);
});

/** The Look Target shards, one per Level, the Glade's Qualities in three. */
const LOOK_SHARDS = [
  "look-meadow",
  "look-glade-low",
  "look-glade-high",
  "look-glade-ultra",
  "look-village",
  "look-desert",
];

Deno.test("M21 §20.2: the Look Target, render node and grass bend e2e run in their shards", () => {
  const shards = ciShards();
  const runIn = (file: string) =>
    shards.filter((shard) => matchesFilter(file, shard)).map((shard) => shard.name);
  assertEquals(runIn("look_targets.e2e.ts"), LOOK_SHARDS);
  assertEquals(runIn("look_load.e2e.ts"), ["look-load"]);
  assertEquals(runIn("render_nodes.e2e.ts"), ["render-nodes"]);
  assertEquals(runIn("grass_bend.e2e.ts"), ["grass-bend"]);
  const visual = shards.filter((shard) => shard.visual !== null);
  // M24 §7.2: twelve visual shards (balanced by measured weight, visual_shards.ts).
  assertEquals(visual.length, 12, "twelve visual shards");
  for (const shard of visual) assertEquals(shard.visual!.count, 12);
});

/** The shards whose `only` takes `file`. */
function shardsRunning(file: string): CiShardFilter[] {
  return ciShards().filter((shard) => matchesFilter(file, shard));
}

Deno.test("M21 §20.2: every Look Target Level at every Quality runs in exactly one look shard, with its warm-up once", () => {
  const shards = shardsRunning("look_targets.e2e.ts");
  for (const level of LOOK_LEVELS) {
    for (const quality of LOOK_QUALITIES) {
      const runIn = shards.filter((shard) =>
        lookLevelPlan(shard.levelShard, level.name, LOOK_QUALITIES)?.qualities.includes(quality)
      );
      assertEquals(runIn.length, 1, `${level.name} at ${quality}: ${runIn.map((s) => s.name)}`);
    }
    const warmUps = shards.filter((shard) =>
      lookLevelPlan(shard.levelShard, level.name, LOOK_QUALITIES)?.warmUp === true
    );
    assertEquals(warmUps.length, 1, `${level.name} warms up in ${warmUps.map((s) => s.name)}`);
  }
  for (const shard of shards) {
    assertEquals(shard.levelShard.levels?.length, 1, `${shard.name} opens one Level`);
  }
});

Deno.test("M21 §20.2: every render node entry runs in exactly one shard", () => {
  const lookShards = shardsRunning("look_targets.e2e.ts");
  const nodeShards = shardsRunning("render_nodes.e2e.ts");
  const lookLevels = new Set<string>(LOOK_LEVELS.map((level) => level.name));
  for (const node of M21_RENDER_NODES) {
    // look_targets.e2e.ts draws the entries on its Level at the Qualities it checks;
    // render_nodes.e2e.ts takes the entries on every other Level.
    const runIn = lookLevels.has(node.level)
      ? lookShards.filter((shard) =>
        lookLevelPlan(shard.levelShard, node.level, LOOK_QUALITIES)?.qualities.includes(
          node.quality,
        )
      )
      : nodeShards.filter((shard) =>
        inLevelShard(shard.levelShard, node.level) &&
        inQualityShard(shard.levelShard, node.quality)
      );
    assertEquals(runIn.length, 1, `${node.id} on ${node.level}: ${runIn.map((s) => s.name)}`);
  }
});

Deno.test("M21 §20.2: ci.yml passes the matrix levels and qualities to the e2e run", async () => {
  const workflow = await readWorkflow("ci.yml");
  assert(workflow.includes("TOYART_E2E_LEVELS: ${{ matrix.shard.levels }}"));
  assert(workflow.includes("TOYART_E2E_QUALITIES: ${{ matrix.shard.qualities }}"));
});

Deno.test("ADR 0130: shard names are unique; a dispatch plans exactly the named shards", () => {
  const names = CI_SHARDS.map((shard) => shard.name);
  assertEquals(new Set(names).size, names.length, "unique shard names");
  assertEquals(planShards("").length, CI_SHARDS.length);
  assertEquals(planShards(" rooms , visual-2 ").map((shard) => shard.name), ["visual-2", "rooms"]);
  assertThrows(() => planShards("nope"), Error, "unknown e2e shard(s) nope");
});

Deno.test("ADR 0130, ADR 0133: every Chromium shard checks for SwiftShader; no trial shard", async () => {
  for (const shard of CI_SHARDS.map((entry) => plannedShard(entry))) {
    assertEquals(shard.renderer, shard.browser === "chromium" ? "swiftshader" : "", shard.name);
  }
  const workflow = await readCi();
  assert(workflow.includes("TOYART_E2E_RENDERER: ${{ matrix.shard.renderer }}"));
  assert(!workflow.includes("llvmpipe"), "ADR 0133 removed the llvmpipe trial");
});

Deno.test("ADR 0130: the CI gate needs every other job", async () => {
  const workflow = await readCi();
  const jobs = [...workflow.slice(workflow.indexOf("\njobs:\n")).matchAll(/^ {2}([\w-]+):\s*$/gm)]
    .map((match) => match[1]).filter((name) => name !== "gate");
  const gate = workflow.slice(workflow.indexOf("\n  gate:\n"));
  const needs = [...gate.slice(0, gate.indexOf("runs-on:")).matchAll(/^ {6}- ([\w-]+)$/gm)]
    .map((match) => match[1]);
  assertEquals(needs.sort(), jobs.sort());
});

Deno.test("M24 §7.2: twelve visual and six frame-budget shards; every case has a measured weight", async () => {
  assertEquals(VISUAL_SHARD_COUNT, 12);
  assertEquals(FRAME_BUDGET_SHARD_COUNT, 6);
  assertEquals(FRAME_BUDGET_SHARDS.length, 6);
  const manifest = await readVisualManifest(
    new URL("../baselines/manifest.json", import.meta.url),
  );
  const unweightedVisual = manifest.cases.filter((item) => !hasCaseWeight("visual", item.id));
  assertEquals(unweightedVisual.map((item) => item.id), [], "add them to shard_weights.json");
  const unweightedBudget = FRAME_BUDGET_CASES.map(frameBudgetWeightKey)
    .filter((key) => !hasCaseWeight("frameBudget", key));
  assertEquals(unweightedBudget, [], "add them to shard_weights.json");
  for (const key of Object.keys(SHARD_WEIGHTS.frameBudget)) {
    assert(
      FRAME_BUDGET_CASES.some((item) => frameBudgetWeightKey(item) === key),
      `${key} is a case`,
    );
  }
  assertEquals(caseWeight("visual", "no-such-case"), SHARD_WEIGHTS.fallbackSeconds.visual);
});

Deno.test("M24 §7.2: the frame-budget shards balance the measured weights (target 6.5 minutes)", () => {
  const seconds = FRAME_BUDGET_SHARDS.map((_, index) =>
    frameBudgetCases(`${index + 1}/${FRAME_BUDGET_SHARDS.length}`).reduce(
      (sum, item) => sum + caseWeight("frameBudget", frameBudgetWeightKey(item)),
      0,
    )
  );
  const heaviest = Math.max(
    ...FRAME_BUDGET_CASES.map((item) => caseWeight("frameBudget", frameBudgetWeightKey(item))),
  );
  const mean = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
  for (const value of seconds) {
    assert(value <= Math.max(mean * 1.25, heaviest), `shard seconds ${seconds.join(", ")}`);
  }
  // About 40 s of each job's `deno task e2e` is the build and the browser.
  assert(Math.max(...seconds) <= 6.5 * 60 - 40, `shard seconds ${seconds.join(", ")}`);
});

/** The text of one job of ci.yml, from its key to the next job. */
function jobText(workflow: string, job: string): string {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  assert(start >= 0, `a ${job} job`);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

Deno.test("M24 §8: the plan selects shards by changed paths; a skipped e2e job passes the gate", async () => {
  const workflow = await readCi();
  const plan = jobText(workflow, "e2e-plan");
  assert(plan.includes("fetch-depth: 0"), "the plan sees the base commit");
  assert(plan.includes("any: ${{ steps.plan.outputs.any }}"), "the plan outputs any");
  assert(plan.includes("shards: ${{ steps.plan.outputs.shards }}"));
  assert(
    plan.includes(
      "CI_BASE_SHA: ${{ github.event_name == 'pull_request' && github.event.pull_request.base.sha || '' }}",
    ),
    "a pull request diffs against its base",
  );
  assert(plan.includes("--allow-run=deno,git apps/sandbox/e2e/ci_shards.ts"), "deno info and git");
  const e2e = jobText(workflow, "e2e");
  assert(e2e.includes("if: needs.e2e-plan.outputs.any == 'true'"), "no shard skips the e2e job");
  const gate = jobText(workflow, "gate");
  assert(gate.includes("CI_E2E_ANY: ${{ needs.e2e-plan.outputs.any }}"), "the gate knows why");
});

Deno.test("M24 §9: the timing-history job runs nightly after e2e and bench, advisory, kept 90 days", async () => {
  const workflow = await readCi();
  const history = jobText(workflow, "timing-history");
  assert(history.includes("if: github.event_name == 'schedule' && !cancelled()"), "schedule only");
  assert(history.includes("needs: [e2e, bench]"));
  assert(/permissions:\s+contents: read\s+actions: read/.test(history), "actions: read");
  assert(
    history.includes(
      "--allow-run=gh tools/ci/previous_history.ts --out timing-history-previous",
    ),
    "downloads the newest earlier scheduled run's timing-history artifact",
  );
  assert(
    history.includes(
      "deno task ci:history --previous timing-history-previous --artifacts ci-artifacts --out timing-history",
    ),
  );
  assert(
    /name: timing-history\s+path: timing-history\/\s+if-no-files-found: ignore\s+retention-days: 90/
      .test(history),
    "uploads timing-history for 90 days",
  );
  assert(jobText(workflow, "gate").includes('--advisory "Timing history'));
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../../../deno.json", import.meta.url)),
  );
  assert(config.tasks["ci:history"].command.endsWith("tools/ci/timing_history.ts"));
});

/** ADR 0136: the pull request smoke tier, in table order. */
const SMOKE_SHARDS = ["visual-smoke", "capture-hello-quality", "editor", "rooms", "demo"];

Deno.test("ADR 0136: the pr tier is the smoke set; every shard says why it has its tier", () => {
  const planned = planShards("");
  assertEquals(shardsOfTier(planned, "pr").map((shard) => shard.name), SMOKE_SHARDS);
  assertEquals(shardsOfTier(planned, "full").length, CI_SHARDS.length, "full runs every shard");
  for (const shard of CI_SHARDS) {
    assert(["pr", "full"].includes(shard.tier), `${shard.name}: tier ${shard.tier}`);
    assert(shard.why.includes(`${shard.tier}:`), `${shard.name}: its why gives the tier's reason`);
  }
  assertEquals(tierOfEvent("pull_request"), "pr");
  for (const event of ["push", "schedule", "workflow_dispatch", "", undefined]) {
    assertEquals(tierOfEvent(event), "full", String(event));
  }
});

Deno.test("ADR 0136: the smoke set covers hello, rooms, visual cases, the editor and the demo", async () => {
  const filesOf = async (name: string) => {
    const shard = ciShards().find((entry) => entry.name === name)!;
    return (await Promise.all(SERVED_APPS.map((app) => e2eFiles(app, shard)))).flat();
  };
  const smokeFiles = (await Promise.all(SMOKE_SHARDS.map(filesOf))).flat();
  for (
    const file of [
      "apps/sandbox/e2e/hello.e2e.ts",
      "apps/sandbox/e2e/rooms.e2e.ts",
      "apps/sandbox/e2e/visual.e2e.ts",
      "apps/sandbox/e2e/editor.e2e.ts",
      "apps/demo/e2e/demo.e2e.ts",
    ]
  ) {
    assert(smokeFiles.includes(file), `the smoke set runs ${file}`);
  }
  await assertDotnetShard("rooms");
});

Deno.test("ADR 0136: visual-smoke runs a few cheap reference cases through TOYART_VISUAL_CASES", async () => {
  const manifest = await readVisualManifest(
    new URL("../baselines/manifest.json", import.meta.url),
  );
  const smoke = planShards("visual-smoke")[0];
  assertEquals(smoke.visualCases, VISUAL_SMOKE_CASES.join(","));
  assertEquals(smoke.visual, "", "no index/count: the case list picks the cases");
  assertEquals(smoke.only, "visual");
  const cases = VISUAL_SMOKE_CASES.map((id) => manifest.cases.find((item) => item.id === id));
  for (const [index, item] of cases.entries()) {
    const id = VISUAL_SMOKE_CASES[index];
    assert(item !== undefined, `${id} is a manifest case`);
    assertEquals(item.pending, undefined, `${id} is not pending`);
    assertEquals(item.waitFor, undefined, `${id} opens a reference Level without generation`);
  }
  assert(cases.some((item) => item?.expect === "differs"), "a negative control");
  // About 40 s of `deno task e2e` is the build and the browser; the job keeps 10 minutes.
  const seconds = VISUAL_SMOKE_CASES.reduce((sum, id) => sum + caseWeight("visual", id), 0);
  assert(seconds <= 240, `visual-smoke cases take ${seconds} s`);
  const workflow = await readCi();
  assert(workflow.includes("TOYART_VISUAL_CASES: ${{ matrix.shard.visualCases }}"));
  assert(
    /if: always\(\) && matrix\.shard\.visualCases != ''\s+uses: actions\/upload-artifact@v\d+\s+with:\s+name: \$\{\{ matrix\.shard\.name \}\}-captures/
      .test(workflow),
    "visual-smoke uploads its captures under a name visual:accept does not take",
  );
});

Deno.test("ADR 0136: pull requests skip the benchmarks and the soak; e2e retries follow the job limit", async () => {
  const workflow = await readCi();
  for (const job of ["bench", "soak-smoke"]) {
    assert(
      jobText(workflow, job).includes(
        "if: ${{ !inputs.shards && github.event_name != 'pull_request' }}",
      ),
      `${job} runs on main, nightly and dispatches only`,
    );
  }
  for (
    const job of [
      "deno",
      "dotnet",
      "aot",
      "unit-tests",
      "template-clients",
      "template",
      "template-aot",
      "template-docker",
    ]
  ) {
    assert(jobText(workflow, job).includes("if: ${{ !inputs.shards }}"), `${job} runs on PRs`);
  }
  const e2e = jobText(workflow, "e2e");
  assert(
    e2e.includes(
      "TOYART_E2E_RETRY_CUTOFF_S: ${{ github.event_name == 'pull_request' && '300' || '600' }}",
    ),
  );
  assert(jobText(workflow, "e2e-plan").includes("CI_EVENT: ${{ github.event_name }}"));
});

Deno.test("ADR 0136: every CI run reports the Timing Budgets; nothing enforces them", async () => {
  const workflow = await readCi();
  assert(jobText(workflow, "e2e").includes("TOYART_E2E_TIMING: report\n"), "report on every event");
  assert(!workflow.includes("enforce"), "no event and no dispatch input enforces them");
  assert(!workflow.includes("inputs.timing"), "the timing dispatch input is gone");
});
