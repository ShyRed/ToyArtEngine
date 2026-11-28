/**
 * Detail recipes (PROC-12, M03 contract §6.4): every recipe builds from the context's uniforms only
 * (it creates no uniform and reads no style value as a JS number), and the lite material class
 * drops the normal output. Uses the recording stand-in (no GPU).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { DETAIL_RECIPES } from "@toyart/style";
import { recordingThree, standInUniform } from "../../three_stand_in.ts";
import type { TslNode } from "../../three_types.ts";
import { buildDetailNodes, type DetailContext } from "./detail_node.ts";

function context(edgeBand: boolean): DetailContext {
  const node = () => standInUniform(0) as unknown as TslNode;
  return {
    position: node(),
    worldPosition: node(),
    height01: node(),
    frequency: node(),
    strength: node(),
    seed: node(),
    glazePooling: node(),
    tickTime: node(),
    viewDir: node(),
    edgeBand: edgeBand ? node() : null,
  };
}

const NORMAL_RECIPES = new Set(["bumps", "fuzz", "grain", "weave", "brush"]);

Deno.test("every recipe builds from the context's uniforms and creates none", () => {
  for (const recipe of DETAIL_RECIPES) {
    const { three, recorder } = recordingThree();
    recorder.armed = true;
    const nodes = buildDetailNodes(three.TSL, recipe, "full", context(recipe === "fiber"));
    assertEquals(recorder.events.filter((event) => event === "TSL.uniform()"), [], recipe);
    assert(nodes.albedoL !== undefined, recipe);
    assertEquals(nodes.normal !== null, NORMAL_RECIPES.has(recipe), `${recipe} normal (full)`);
    assertEquals(nodes.emissive !== null, recipe === "glints", `${recipe} emissive`);
  }
});

Deno.test("the lite class keeps albedo detail and drops every normal perturbation", () => {
  for (const recipe of DETAIL_RECIPES) {
    const { three } = recordingThree();
    const nodes = buildDetailNodes(three.TSL, recipe, "lite", context(false));
    assertEquals(nodes.normal, null, recipe);
  }
});

Deno.test("only the fuzz recipe shifts hue (felt's low-frequency variation)", () => {
  for (const recipe of DETAIL_RECIPES) {
    const { three } = recordingThree();
    const nodes = buildDetailNodes(three.TSL, recipe, "full", context(false));
    assertEquals(nodes.hueDeg !== null, recipe === "fuzz", recipe);
  }
});
