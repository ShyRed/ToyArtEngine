/**
 * The `E2E plan` (ADR 0136 over ADR 0134): a pull request plans only the smoke tier, narrowed by
 * its changed paths; pushes to `main`, the nightly schedule and dispatches plan every shard; a
 * dispatch that names shards gets exactly those. Uses a stubbed import graph.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { importGraphOf } from "./ci_import_graph.ts";
import { type E2ePlanInput, planE2e, planSummary } from "./ci_plan.ts";
import { CI_SHARDS, planShards } from "./ci_shards.ts";

/** The pull request smoke tier, in table order. */
const SMOKE = ["visual-smoke", "capture-hello-quality", "editor", "rooms", "demo"];
const ALL = CI_SHARDS.map((shard) => shard.name);
const names = (plan: { readonly shards: readonly { readonly name: string }[] }) =>
  plan.shards.map((shard) => shard.name);

/** A stub graph: a smoke e2e file and a full-tier one, and the helpers they import. */
const GRAPH = importGraphOf(
  new Map([
    ["apps/sandbox/e2e/hello.e2e.ts", ["apps/sandbox/e2e/hello_scenario.ts"]],
    ["apps/sandbox/e2e/music.e2e.ts", ["apps/sandbox/e2e/music_page.ts"]],
  ]),
);

function plan(input: Partial<E2ePlanInput>) {
  return planE2e({ selection: "", event: "", changedFiles: null, importGraph: GRAPH, ...input });
}

Deno.test("a pull request without changed paths plans exactly the smoke tier", () => {
  const planned = plan({ event: "pull_request" });
  assertEquals(names(planned), SMOKE);
  assertEquals(planned.tier, "pr");
  assert(planned.shards.every((shard) => shard.tier === "pr"));
});

Deno.test("a pull request selects only smoke shards, whatever its paths", () => {
  for (
    const files of [
      ["packages/render/src/x.ts"],
      ["apps/sandbox/e2e/music_page.ts", "packages/engine/mod.ts"],
      ["server/src/A.cs", "tools/perf/budgets.json", "apps/sandbox/e2e/look_load.e2e.ts"],
    ]
  ) {
    const planned = plan({ event: "pull_request", changedFiles: files });
    assert(planned.shards.every((shard) => SMOKE.includes(shard.name)), names(planned).join());
    assert([...planned.selectedBy.keys()].every((name) => SMOKE.includes(name)));
  }
});

Deno.test("an unknown path on a pull request selects the whole smoke set", () => {
  for (const file of ["packages/render/src/x.ts", "deno.json", ".github/workflows/ci.yml"]) {
    const planned = plan({ event: "pull_request", changedFiles: [file] });
    assertEquals(names(planned), SMOKE, file);
    assertEquals([...planned.selectedBy.values()], SMOKE.map(() => file));
  }
});

Deno.test("a docs-only pull request selects no shard", () => {
  const planned = plan({
    event: "pull_request",
    changedFiles: ["docs/performance.md", "README.md", "docs/adr/0136-x.md", "CONTEXT.md"],
  });
  assertEquals(planned.shards, []);
  assertStringIncludes(planSummary(planned), "No e2e shard selected for these paths");
});

Deno.test("a pull request narrows the smoke set by path; full-tier files select nothing", () => {
  assertEquals(
    names(plan({ event: "pull_request", changedFiles: ["server/src/A.cs"] })),
    ["rooms"],
    "the smoke shard that runs the DevHost",
  );
  assertEquals(
    names(plan({ event: "pull_request", changedFiles: ["apps/sandbox/e2e/hello_scenario.ts"] })),
    ["capture-hello-quality"],
  );
  assertEquals(
    names(plan({ event: "pull_request", changedFiles: ["packages/editor/src/x.tsx"] })),
    ["editor"],
  );
  // Only music.e2e.ts imports it, and the music shard is full-tier: no smoke shard, not all.
  assertEquals(
    plan({ event: "pull_request", changedFiles: ["apps/sandbox/e2e/music_page.ts"] }).shards,
    [],
  );
  assertEquals(plan({ event: "pull_request", changedFiles: ["tools/perf/x.ts"] }).shards, []);
});

Deno.test("a push to main, the nightly schedule and a dispatch without shards plan every shard", () => {
  for (const event of ["push", "schedule", "workflow_dispatch", ""]) {
    const planned = plan({ event });
    assertEquals(names(planned), ALL, event);
    assertEquals(planned.tier, "full");
    assertEquals(planned.changedFiles, null);
  }
  assertEquals(planShards("").length, ALL.length);
});

Deno.test("a dispatch that names shards plans exactly those, of any tier", () => {
  const planned = plan({ event: "workflow_dispatch", selection: " look-load , rooms " });
  assertEquals(names(planned), ["look-load", "rooms"]);
  assertEquals(planned.tier, null);
  assertThrows(() => plan({ selection: "nope" }), Error, "unknown e2e shard(s) nope");
});

Deno.test("the plan summary names the tier", () => {
  assertStringIncludes(planSummary(plan({ event: "pull_request" })), "smoke tier (ADR 0136)");
  assertStringIncludes(planSummary(plan({ event: "push" })), "every shard (full run)");
  assertStringIncludes(
    planSummary(plan({ event: "workflow_dispatch", selection: "rooms" })),
    "the shards the dispatch named",
  );
  const narrowed = planSummary(
    plan({ event: "pull_request", changedFiles: ["server/src/A.cs"] }),
  );
  assertStringIncludes(narrowed, "| rooms | `server/src/A.cs` |");
});
