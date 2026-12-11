/**
 * Path-selected e2e shards (QA-26, M24 §8): the Shard Path Table, `selectShards` over a stubbed
 * import graph, the import graph from `deno info --json` output, and the plan's summary.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  explainShardSelection,
  globRegExp,
  matchingRule,
  selectShards,
  SHARD_PATH_RULES,
} from "./ci_paths.ts";
import { CI_SHARDS, planShards } from "./ci_shards.ts";
import { importGraphFromInfo, importGraphOf } from "./ci_import_graph.ts";
import { parseChangedFiles, planSummary } from "./ci_plan.ts";

const ALL = planShards("");
/** The shards that run look_targets.e2e.ts or look_load.e2e.ts. */
const LOOK_SHARDS = [
  "look-meadow",
  "look-glade-low",
  "look-glade-high",
  "look-glade-ultra",
  "look-village",
  "look-desert",
  "look-load",
];
const names = (shards: readonly { readonly name: string }[]) => shards.map((shard) => shard.name);

/** A stub graph: two e2e files and the helpers they import. */
const GRAPH = importGraphOf(
  new Map([
    ["apps/sandbox/e2e/hello.e2e.ts", ["apps/sandbox/e2e/hello_scenario.ts"]],
    ["apps/sandbox/e2e/quality.e2e.ts", ["apps/sandbox/e2e/hello_scenario.ts"]],
    ["apps/sandbox/e2e/music.e2e.ts", ["apps/sandbox/e2e/music_page.ts"]],
  ]),
);

Deno.test("a docs-only change selects no shard", () => {
  const files = ["docs/performance.md", "README.md", "packages/render/README.md", "CONTEXT.md"];
  assertEquals(selectShards(files, ALL, GRAPH), []);
  assertEquals(selectShards(["LICENSE", "docs/adr/0134-x.md"], ALL, GRAPH), []);
});

Deno.test("a packages/render change selects every shard", () => {
  assertEquals(names(selectShards(["packages/render/src/x.ts"], ALL, GRAPH)), names(ALL));
});

Deno.test("an e2e helper selects exactly the shards of the e2e files importing it", () => {
  assertEquals(
    names(selectShards(["apps/sandbox/e2e/hello_scenario.ts"], ALL, GRAPH)),
    ["capture-hello-quality"],
  );
  assertEquals(names(selectShards(["apps/sandbox/e2e/music_page.ts"], ALL, GRAPH)), ["music"]);
  // An e2e file imports itself.
  assertEquals(names(selectShards(["apps/sandbox/e2e/music.e2e.ts"], ALL, GRAPH)), ["music"]);
});

Deno.test("a path matching no rule and no importer selects every shard", () => {
  for (const file of ["protocol/schema.ts", "deno.json", ".github/workflows/ci.yml", "x/y.ts"]) {
    assertEquals(names(selectShards([file], ALL, GRAPH)), names(ALL), file);
  }
});

Deno.test("the rules: server, templates, soak, perf, editor and content Markdown", () => {
  const dotnet = CI_SHARDS.filter((shard) => shard.dotnet).map((shard) => shard.name);
  assertEquals(names(selectShards(["server/src/A.cs"], ALL, GRAPH)), dotnet);
  assertEquals(selectShards(["templates/content/toyart-game/x.ts"], ALL, GRAPH), []);
  // critical.e2e.ts reads the admin API through tools/soak/soak_sampler.ts.
  assertEquals(
    names(selectShards(["tools/soak/soak_sampler.ts"], ALL, GRAPH)),
    ["critical", "memory-desktop", "memory-mobile"],
  );
  const perf = names(selectShards(["tools/perf/budgets.json"], ALL, GRAPH));
  for (const shard of ["perf-e2e", "memory-desktop", "frame-budget-1"]) {
    assert(perf.includes(shard), `${shard} in ${perf.join(", ")}`);
  }
  // The Look Target shards read compileHitchMs and the load limits from budgets.json.
  for (const shard of LOOK_SHARDS) assert(perf.includes(shard), `${shard} in ${perf.join(", ")}`);
  // M22 §18: the demo smoke e2e checks the download limit from budgets.json.
  assert(perf.includes("demo"), `demo in ${perf.join(", ")}`);
  assert(
    perf.every((name) => /^(frame-budget-\d+|perf-e2e|memory-\w+|look-[\w-]+|demo)$/.test(name)),
    perf.join(", "),
  );
  // procgen_paint.e2e.ts paints with the editor's Kit brush.
  assertEquals(
    names(selectShards(["packages/editor/src/x.tsx"], ALL, GRAPH)),
    ["editor", "editor-server", "procgen", "rest"],
  );
  assertEquals(
    names(selectShards(["apps/demo/content/notes.md"], ALL, GRAPH)),
    names(ALL),
    "Markdown in a Content Folder is content",
  );
});

Deno.test("the selection is the union over files, in shard order, with the first selecting file", () => {
  const files = [
    "docs/x.md",
    "apps/sandbox/e2e/music_page.ts",
    "tools/soak/a.ts",
    "apps/sandbox/e2e/music.e2e.ts",
  ];
  const explained = explainShardSelection(files, ALL, GRAPH);
  assertEquals([...explained], [
    ["critical", "tools/soak/a.ts"],
    ["music", "apps/sandbox/e2e/music_page.ts"],
    ["memory-desktop", "tools/soak/a.ts"],
    ["memory-mobile", "tools/soak/a.ts"],
  ]);
});

Deno.test("TAE9726: every rule of the Shard Path Table names existing shards", () => {
  const known = new Set(CI_SHARDS.map((shard) => shard.name));
  for (const rule of SHARD_PATH_RULES) {
    if (rule.shards === "none") continue;
    assert(rule.shards.length > 0, `TAE9726: ${rule.paths.join(", ")} names no shard`);
    for (const name of rule.shards) {
      assert(known.has(name), `TAE9726: ${rule.paths.join(", ")} names unknown shard ${name}`);
    }
    assert(rule.reason.length > 0);
  }
});

Deno.test("globs: ** spans folders (or none), * stays in one", () => {
  assert(globRegExp("**/*.md").test("README.md"));
  assert(globRegExp("**/*.md").test("a/b/c.md"));
  assert(globRegExp("docs/**").test("docs/a/b.png"));
  assert(!globRegExp("docs/**").test("apps/docs/a"));
  assert(globRegExp("apps/*/content/**/*.md").test("apps/demo/content/a/b.md"));
  assert(!globRegExp("apps/*/content/**/*.md").test("apps/demo/x/content/a.md"));
  assertEquals(matchingRule("packages/render/src/x.ts"), null);
});

Deno.test("the import graph walks deno info's module graph and keeps e2e-folder modules", () => {
  const root = new URL("file:///repo/");
  const code = (specifier: string) => ({ code: { specifier } });
  const info = {
    roots: ["file:///tmp/root.ts"],
    modules: [
      {
        specifier: "file:///tmp/root.ts",
        dependencies: [
          code("file:///repo/apps/sandbox/e2e/hello.e2e.ts"),
          code("file:///repo/apps/sandbox/e2e/music.e2e.ts"),
        ],
      },
      {
        specifier: "file:///repo/apps/sandbox/e2e/hello.e2e.ts",
        dependencies: [
          code("file:///repo/apps/sandbox/e2e/hello_scenario.ts"),
          code("jsr:@std/assert@1.0.19"),
        ],
      },
      {
        specifier: "file:///repo/apps/sandbox/e2e/hello_scenario.ts",
        dependencies: [code("file:///repo/packages/render/mod.ts")],
      },
      {
        specifier: "file:///repo/packages/render/mod.ts",
        dependencies: [code("file:///repo/apps/sandbox/e2e/deep_helper.ts")],
      },
      { specifier: "file:///repo/apps/sandbox/e2e/deep_helper.ts" },
      { specifier: "file:///repo/apps/sandbox/e2e/music.e2e.ts" },
      { specifier: "jsr:@std/assert@1.0.19" },
    ],
  };
  const graph = importGraphFromInfo(
    info,
    ["apps/sandbox/e2e/hello.e2e.ts", "apps/sandbox/e2e/music.e2e.ts"],
    root,
  );
  assertEquals([...graph.keys()].sort(), [
    "apps/sandbox/e2e/deep_helper.ts",
    "apps/sandbox/e2e/hello.e2e.ts",
    "apps/sandbox/e2e/hello_scenario.ts",
    "apps/sandbox/e2e/music.e2e.ts",
  ]);
  assertEquals([...graph.get("apps/sandbox/e2e/deep_helper.ts")!], [
    "apps/sandbox/e2e/hello.e2e.ts",
  ]);
  assertEquals([...graph.get("apps/sandbox/e2e/music.e2e.ts")!], ["apps/sandbox/e2e/music.e2e.ts"]);
});

Deno.test("the plan reads the changed files and summarises the selection", () => {
  assertEquals(parseChangedFiles("a.ts\n\n b.md ,c.ts\n"), ["a.ts", "b.md", "c.ts"]);
  const none = planSummary({
    shards: [],
    tier: "pr",
    selectedBy: new Map(),
    changedFiles: ["docs/x.md"],
  });
  assert(none.includes("No e2e shard selected for these paths"), none);
  const music = ALL.filter((shard) => shard.name === "music");
  const some = planSummary({
    shards: music,
    tier: "full",
    selectedBy: new Map([["music", "apps/sandbox/e2e/music_page.ts"]]),
    changedFiles: ["apps/sandbox/e2e/music_page.ts"],
  });
  assert(some.includes("| music | `apps/sandbox/e2e/music_page.ts` |"), some);
  const all = planSummary({ shards: ALL, tier: "full", selectedBy: new Map(), changedFiles: null });
  assert(all.includes("no path selection"), all);
});
