import { assert, assertEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { createFogParams, fogFactor, fogParamsFromVector } from "../sky/fog_params.ts";
import { FogNode } from "./fog_node.ts";
import { opsOf, recordingThree, recordOf } from "./post/recording_tsl.ts";
import type { Scene } from "./three_types.ts";

function countingScene() {
  let node: unknown = null;
  const scene = {
    assignments: 0,
    get fogNode() {
      return node;
    },
    set fogNode(value: unknown) {
      scene.assignments++;
      node = value;
    },
  };
  return scene;
}

Deno.test("fog node: set once at creation and never replaced by style changes", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const fog = new FogNode(three, scene as unknown as Scene);
  assertEquals(scene.assignments, 1);
  for (const id of ["diorama", "storybook", "diorama"] as const) {
    fog.apply(fogParamsFromVector(styleVectorOf(id), createFogParams()));
  }
  assertEquals(scene.assignments, 1);
  assertEquals(recordOf(scene.fogNode)?.op, "fog");
  const ops = opsOf(scene.fogNode);
  assert(ops.has("positionView") && ops.has("positionWorld") && ops.has("exp"));
});

Deno.test("fog node: maxOpacity 0 is no fog (Storybook) as a uniform value", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const fog = new FogNode(three, scene as unknown as Scene);
  const params = fogParamsFromVector(styleVectorOf("storybook"), createFogParams());
  fog.apply(params);
  assertEquals(fog.uniforms.maxOpacity.value, 0);
  assertEquals(fogFactor(params, 500, 0), 0);
});

Deno.test("fog node: the height factor uniforms follow the style", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const fog = new FogNode(three, scene as unknown as Scene);
  const vector = styleVectorOf("diorama");
  vector[styleChannel("fog.heightDensity")] = 0.4;
  vector[styleChannel("fog.heightFalloff")] = 0.5;
  vector[styleChannel("fog.baseHeight")] = -1;
  fog.apply(fogParamsFromVector(vector, createFogParams()));
  assertEquals(fog.uniforms.heightDensity.value, 0.4);
  assertEquals(fog.uniforms.heightFalloff.value, 0.5);
  assertEquals(fog.uniforms.baseHeight.value, -1);
});
