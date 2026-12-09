import { assert, assertEquals } from "@std/assert";
import { BAKE_RECIPES } from "@toyart/procgen";
import { recordingThree } from "../three_stand_in.ts";
import { createBakeQuad } from "./bake_graph.ts";
import { bakeUniformValues } from "./bake_params.ts";

Deno.test("every Bake Recipe builds one quad material; a bake only writes uniforms", () => {
  const { three, recorder } = recordingThree();
  for (const recipe of BAKE_RECIPES) {
    const quad = createBakeQuad(three, recipe);
    assert(quad !== null, recipe);
    assertEquals(quad.material.name, `bake:${recipe}`);
    assertEquals(quad.material.toneMapped, false);
    recorder.events.length = 0;
    recorder.armed = true;
    quad.set(bakeUniformValues({ recipe, seed: 9 }), 256);
    recorder.armed = false;
    assertEquals(
      recorder.events.filter((event) => !event.includes(".value")),
      [],
      `${recipe}: no node built while baking (I2)`,
    );
  }
});

Deno.test("no quad without QuadMesh (recording stand-ins of older modules)", () => {
  const three = { TSL: {} } as unknown as Parameters<typeof createBakeQuad>[0];
  assertEquals(createBakeQuad(three, "grain"), null);
});
