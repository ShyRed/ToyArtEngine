/**
 * Tests of the `toyart/no-nondeterminism-in-tick` lint rule (invariant 4, §14.2 of the M01
 * contract). Fixtures are inline strings, so no file in the repository breaks `deno task lint`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import plugin from "./no_nondeterminism_in_tick.ts";

const RULE = "toyart/no-nondeterminism-in-tick";

/** The source text of every diagnostic the rule reports for `source`. */
function reported(source: string): string[] {
  return Deno.lint.runPlugin(plugin, "fixture.ts", source)
    .filter((diagnostic) => diagnostic.id === RULE)
    .map((diagnostic) => source.slice(diagnostic.range[0], diagnostic.range[1]));
}

Deno.test("reports all four calls in the run of a defineSystem without a phase", () => {
  const source = `
    defineSystem({
      run(world, ctx) {
        const a = Date.now();
        const b = performance.now();
        const c = new Date();
        const d = Math.random();
      },
    });
  `;
  assertEquals(reported(source), [
    "Date.now()",
    "performance.now()",
    "new Date()",
    "Math.random()",
  ]);
});

Deno.test("reports in Tick phases, including nested callbacks and arrow run functions", () => {
  for (const phase of ["preTick", "tick", "postTick"]) {
    const source = `
      engine.defineSystem({
        phase: "${phase}",
        run: (world) => {
          [1, 2].forEach(() => Math.random());
        },
      });
    `;
    assertEquals(reported(source), ["Math.random()"], phase);
  }
});

Deno.test("does not report in frame phases or outside run", () => {
  const source = `
    defineSystem({ phase: "preRender", run() { performance.now(); } });
    defineSystem({ phase: "input", run() { Date.now(); } });
    defineSystem({ phase: "postRender", run: () => new Date() });
    defineSystem({ phase: somePhase, run() { Math.random(); } });
    defineSystem({ doc: String(Date.now()), run() {} });
    const seed = Math.random();
    function helper() { return Date.now(); }
  `;
  assertEquals(reported(source), []);
});

Deno.test("reports bare-function Systems in definePlugin and defineBehavior systems objects", () => {
  const source = `
    definePlugin({
      name: "p",
      systems: {
        spin: (world) => { Math.random(); },
        clock(world) { return Date.now(); },
        tracked: defineSystem({ phase: "render", run() { performance.now(); } }),
      },
      setup() { Date.now(); },
    });
    defineBehavior({ component: Spinner, systems: { wobble: function () { new Date(); } } });
  `;
  assertEquals(reported(source), ["Math.random()", "Date.now()", "new Date()"]);
});

Deno.test("does not follow calls into helpers and ignores other systems objects", () => {
  const source = `
    function jitter() { return Math.random(); }
    definePlugin({ name: "p", systems: { move: () => jitter() } });
    makeThing({ systems: { move: () => Math.random() } });
    const config = { systems: { move: () => Date.now() } };
  `;
  assertEquals(reported(source), []);
});
