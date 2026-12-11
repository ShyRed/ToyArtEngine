/**
 * Headless checks of the cascades' far caster filter (M23 §5.2) with a stand-in for three's
 * `CSMShadowNode`: only the last cascade's `renderShadow` is wrapped, `update` sets the minimum
 * radius from the far cascade's ortho width, map size and the Quality texels, and one cascade
 * filters nothing. The GPU behaviour of the cascades is in `cascades_gpu_test.ts`.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { farCasterMinRadiusM } from "../../shadows/caster_radius.ts";
import type { CsmShadowNodeConstructor } from "../three_types_post.ts";
import { createCascades } from "./cascades.ts";

interface FakeShadowNode {
  renderShadow(frame: unknown): void;
  dispose(): void;
}

/** Builds a fake `CSMShadowNode` class with `count` cascades of `widths` metres. */
function fakeCsm(count: number, widths: readonly number[], mapSize: number) {
  const originals: ((frame: unknown) => void)[] = [];
  class FakeCsm {
    fade = false;
    camera: unknown = null;
    lights: {
      shadow: {
        bias: number;
        normalBias: number;
        intensity: number;
        radius: number;
        filterNode?: unknown;
        mapSize: { width: number };
        camera: { left: number; right: number; far: number };
      };
    }[] = [];
    _shadowNodes: FakeShadowNode[] = [];
    constructor(_light: unknown, _data: unknown) {}
    _init(_builder: unknown): void {
      for (let index = 0; index < count; index++) {
        const half = widths[index] / 2;
        this.lights.push({
          shadow: {
            bias: 0,
            normalBias: 0,
            intensity: 1,
            radius: 1,
            mapSize: { width: mapSize },
            camera: { left: -half, right: half, far: 1 },
          },
        });
        const original = () => {};
        originals.push(original);
        this._shadowNodes.push({ renderShadow: original, dispose() {} });
      }
    }
    updateFrustums(): void {}
    dispose(): void {}
  }
  return { Csm: FakeCsm as unknown as CsmShadowNodeConstructor, originals };
}

type Built = { _init(builder: unknown): void; _shadowNodes: FakeShadowNode[] };

Deno.test("only the last cascade's renderShadow is wrapped; update sets its minimum radius", () => {
  const { Csm, originals } = fakeCsm(2, [24, 120], 2048);
  const cascades = createCascades(Csm, {}, null);
  const node = cascades.node as unknown as Built;
  node._init({});
  assertStrictEquals(node._shadowNodes[0].renderShadow, originals[0], "near cascade untouched");
  assert(node._shadowNodes[1].renderShadow !== originals[1], "far cascade wrapped");
  cascades.update({ intensity: 1, radius: 2 }, 8);
  assertAlmostEquals(cascades.farCasters.minRadiusM, farCasterMinRadiusM(8, 120, 2048), 1e-9);
  assertAlmostEquals(cascades.farCasters.minRadiusM, 8 * 120 / 2048 / 2, 1e-9);
  cascades.update({ intensity: 1, radius: 2 }, 0);
  assertEquals(cascades.farCasters.minRadiusM, 0, "texels 0 filters nothing");
  cascades.update({ intensity: 1, radius: 2 });
  assertEquals(cascades.farCasters.minRadiusM, 0, "the default filters nothing");
});

Deno.test("one cascade: nothing is wrapped or filtered", () => {
  const { Csm, originals } = fakeCsm(1, [64], 1024);
  const cascades = createCascades(Csm, {}, null);
  const node = cascades.node as unknown as Built;
  node._init({});
  assertStrictEquals(node._shadowNodes[0].renderShadow, originals[0]);
  cascades.update({ intensity: 1, radius: 2 }, 8);
  assertEquals(cascades.farCasters.minRadiusM, 0);
});
