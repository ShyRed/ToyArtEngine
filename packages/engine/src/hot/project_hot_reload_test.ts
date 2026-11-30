/**
 * Behavior hot reload, engine side (M08 §18): a Project Definition update is queued and applied at
 * the next Frame boundary through `simulation.hotReplace` (a real Simulation included); Level Scripts swap their functions behind
 * forwarders; listeners get the report; `__toyartHot` is installed and removed per Game.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  captureLogs,
  type ComponentName,
  createSimulation,
  defineBehavior,
  defineComponent,
  definePlugin,
  defineSystem,
  field,
  type Plugin,
  type World,
} from "@toyart/core";
import type { LevelContext, LevelScript } from "@toyart/world";
import type { ProjectDefinition } from "../project.ts";
import { createHotLevelScripts } from "./hot_level_scripts.ts";
import {
  createProjectHotReload,
  type HotGlobals,
  type HotReplaceReportLike,
  installToyartHot,
} from "./project_hot_reload.ts";

/** A project with these Plugins and Level Scripts. */
function project(
  plugins: readonly Plugin[],
  levelScripts: Record<string, LevelScript> = {},
): ProjectDefinition {
  return { name: "hot-test", projectUrl: "file:///hot/toyart.project.ts", plugins, levelScripts };
}

/** A registry fake recording hotReplace calls. */
function fakeRegistry() {
  const calls: string[][] = [];
  return {
    calls,
    hotReplace(plugins: readonly Plugin[]): HotReplaceReportLike {
      calls.push(plugins.map((plugin) => plugin.name));
      return {
        plugins: plugins.map((plugin) => plugin.name),
        components: [{ name: "spinner", added: ["speed"], removed: ["old"] }],
        skipped: [],
      };
    },
  };
}

const noWorld = {} as World;
const noContext = {} as LevelContext;

Deno.test("projectChanged queues; applyPending replaces at the Frame boundary and reports", () => {
  const registry = fakeRegistry();
  const scripts = createHotLevelScripts({}, true);
  const hot = createProjectHotReload(registry, scripts);
  const reports: HotReplaceReportLike[] = [];
  hot.onHotReplace((report) => reports.push(report));

  assertEquals(hot.applyPending(), null, "nothing queued");
  const game = definePlugin({ name: "game" });
  hot.projectChanged(project([game]));
  assertEquals(registry.calls, [], "nothing happens until the Frame boundary");
  const logs = captureLogs();
  let report: HotReplaceReportLike | null;
  try {
    report = hot.applyPending();
  } finally {
    logs.dispose();
  }
  assertEquals(registry.calls, [["game"]]);
  assertEquals(report?.components, [{ name: "spinner", added: ["speed"], removed: ["old"] }]);
  assertEquals(reports.length, 1);
  assertEquals(hot.applyPending(), null, "applied once");
});

Deno.test("a newer update before the Frame boundary replaces the older one", () => {
  const registry = fakeRegistry();
  const hot = createProjectHotReload(registry, createHotLevelScripts(undefined, true));
  hot.projectChanged(project([definePlugin({ name: "first" })]));
  hot.projectChanged(project([definePlugin({ name: "second" })]));
  const logs = captureLogs();
  try {
    hot.applyPending();
  } finally {
    logs.dispose();
  }
  assertEquals(registry.calls, [["second"]]);
});

Deno.test("Level Scripts swap their functions; new names are skipped (a reload adds them)", () => {
  const ran: string[] = [];
  const scripts = createHotLevelScripts({ intro: () => ran.push("old") }, true);
  const registered = scripts.scripts!;
  const hot = createProjectHotReload(fakeRegistry(), scripts);

  registered.intro(noWorld, noContext);
  hot.projectChanged(project([], { intro: () => ran.push("new"), extra: () => {} }));
  const logs = captureLogs();
  let report: HotReplaceReportLike | null;
  try {
    report = hot.applyPending();
  } finally {
    logs.dispose();
  }
  registered.intro(noWorld, noContext);
  assertEquals(ran, ["old", "new"], "the registered forwarder runs the new function");
  assert(report!.skipped.some((line) => line.includes("extra")));
});

Deno.test("outside dev builds Level Scripts are registered as they are and never swapped", () => {
  const intro: LevelScript = () => {};
  const scripts = createHotLevelScripts({ intro }, false);
  assertEquals(scripts.scripts?.intro, intro);
  assertEquals(scripts.update({ intro: () => {} }), { replaced: [], skipped: [] });
});

/** A Plugin with one Behavior `hotCounter` whose System adds `step` every Tick. */
function counterPlugin(step: number, extraField: boolean): Plugin {
  const component = defineComponent("hotCounter", {
    doc: "Counts.",
    fields: {
      count: field.number({ default: 0 }),
      ...(extraField ? { label: field.string({ default: "new" }) } : {}),
    },
  });
  return definePlugin({
    name: "hotGame",
    behaviors: [
      defineBehavior({
        component,
        systems: {
          countUp: defineSystem({
            queries: { counters: { with: ["hotCounter" as ComponentName] } },
            run(_world, ctx) {
              for (const entity of ctx.queries.counters.entities) {
                (entity as unknown as Record<string, { count: number }>).hotCounter.count += step;
              }
            },
          }),
        },
      }),
    ],
  });
}

Deno.test("with a real Simulation the new System runs and added fields get their defaults", () => {
  const simulation = createSimulation({ plugins: [counterPlugin(1, false)] });
  const entity = simulation.world.spawn({ hotCounter: {} } as never) as unknown as {
    hotCounter: { count: number; label?: string };
  };
  simulation.step(2);
  const hot = createProjectHotReload(simulation, createHotLevelScripts(undefined, true));
  hot.projectChanged(project([counterPlugin(10, true)]));
  const logs = captureLogs();
  let report: HotReplaceReportLike | null;
  try {
    report = hot.applyPending();
  } finally {
    logs.dispose();
  }
  assertEquals(report?.components, [{ name: "hotCounter", added: ["label"], removed: [] }]);
  simulation.step(1);
  assertEquals(entity.hotCounter, { count: 12, label: "new" });
});

Deno.test("an update without a project is ignored with a warning; a throwing replace is logged", () => {
  const hot = createProjectHotReload({
    hotReplace: () => {
      throw new Error("schema mismatch");
    },
  }, createHotLevelScripts(undefined, true));
  const logs = captureLogs();
  try {
    hot.projectChanged({ not: "a project" });
    assertEquals(hot.applyPending(), null);
    hot.projectChanged(project([]));
    assertEquals(hot.applyPending(), null);
    assertEquals(logs.records.map((record) => record.level), ["warn", "error"]);
  } finally {
    logs.dispose();
  }
});

Deno.test("__toyartHot is installed per Game and removed only while it is still ours", () => {
  const target: HotGlobals = {};
  const first = createProjectHotReload(fakeRegistry(), createHotLevelScripts(undefined, true));
  const second = createProjectHotReload(fakeRegistry(), createHotLevelScripts(undefined, true));
  const removeFirst = installToyartHot(target, first);
  assertEquals(target.__toyartHot, first);
  const removeSecond = installToyartHot(target, second);
  removeFirst();
  assertEquals(target.__toyartHot, second);
  removeSecond();
  assertEquals("__toyartHot" in target, false);
});
