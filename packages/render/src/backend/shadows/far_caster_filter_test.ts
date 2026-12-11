/**
 * The far cascade caster filter (M23 §5.2, ADR 0143): small casters are skipped only inside the
 * wrapped `renderShadow`, large ones are forwarded to the shadow render-object function, the
 * original function is restored after the call (also when it throws), and a threshold of 0 renders
 * untouched.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import {
  casterWorldRadius,
  FarCasterFilter,
  type FilteredCaster,
  type FilteredGeometry,
  MAX_INSTANCE_SCALE_KEY,
  type RenderObjectFunction,
  type RenderObjectHost,
  type WrappableShadowNode,
} from "./far_caster_filter.ts";

/** A caster with a uniform world scale and an optional instance scale. */
function caster(scale = 1, instanceScale?: number): FilteredCaster {
  const elements = new Float32Array(16);
  elements[0] = scale;
  elements[5] = scale;
  elements[10] = scale;
  elements[15] = 1;
  return {
    matrixWorld: { elements },
    userData: instanceScale === undefined ? {} : { [MAX_INSTANCE_SCALE_KEY]: instanceScale },
  };
}

function geometry(radius: number | null): FilteredGeometry {
  return { boundingSphere: radius === null ? null : { radius } };
}

/** A renderer with a render-object function slot, as three 0.187's. */
class FakeHost implements RenderObjectHost {
  current: RenderObjectFunction | null = null;
  getRenderObjectFunction() {
    return this.current;
  }
  setRenderObjectFunction(fn: RenderObjectFunction | null) {
    this.current = fn;
  }
}

/**
 * A shadow node whose `renderShadow` sends every caster through the renderer's current function,
 * after `updateShadow` installed the shadow function (which records what it drew).
 */
function shadowNode(casters: readonly [FilteredCaster, FilteredGeometry][]) {
  const drawn: FilteredCaster[] = [];
  const shadowFunction: RenderObjectFunction = (object) => drawn.push(object);
  const seenInside: (RenderObjectFunction | null)[] = [];
  const node: WrappableShadowNode = {
    renderShadow(frame) {
      const host = frame.renderer as FakeHost;
      seenInside.push(host.current);
      for (const [object, geo] of casters) {
        host.current?.(object, null, null, geo, null, null, null, null, 0);
      }
    },
  };
  const host = new FakeHost();
  /** three's `updateShadow`: installs the shadow function around `renderShadow`, restores it. */
  const updateShadow = () => {
    const previous = host.current;
    host.current = shadowFunction;
    node.renderShadow({ renderer: host });
    host.current = previous;
  };
  return { node, host, drawn, shadowFunction, seenInside, updateShadow };
}

Deno.test("casterWorldRadius: geometry sphere × world scale × instance scale; -1 without a sphere", () => {
  assertEquals(casterWorldRadius(caster(), geometry(0.5)), 0.5);
  assertEquals(casterWorldRadius(caster(2), geometry(0.5)), 1);
  assertEquals(casterWorldRadius(caster(2, 1.5), geometry(0.5)), 1.5);
  const stretched = caster();
  (stretched.matrixWorld.elements as Float32Array)[5] = 3; // the longest axis counts
  assertEquals(casterWorldRadius(stretched, geometry(1)), 3);
  assertEquals(casterWorldRadius(caster(), geometry(null)), -1);
});

Deno.test("the far filter skips a small caster and forwards a large one inside the wrapped render", () => {
  const small = caster(1, 1);
  const large = caster(1, 4);
  const sphereless = caster();
  const { node, host, drawn, shadowFunction, seenInside, updateShadow } = shadowNode([
    [small, geometry(0.2)],
    [large, geometry(0.2)],
    [sphereless, geometry(null)],
  ]);
  const filter = new FarCasterFilter();
  filter.install(node);
  filter.minRadiusM = 0.5;
  const outside: RenderObjectFunction = () => {};
  host.current = outside;
  updateShadow();
  assertEquals(drawn, [large, sphereless], "0.2 m skipped, 0.8 m drawn, no sphere kept");
  assertEquals(filter.skipped, 1);
  assertEquals(filter.kept, 2);
  assert(seenInside[0] !== shadowFunction, "the filter is installed during the call");
  assertStrictEquals(host.current, outside, "restored after the shadow render");
});

Deno.test("the far filter forwards every caster when its radius is 0 (low, one cascade, texels 0)", () => {
  const small = caster();
  const { node, drawn, shadowFunction, seenInside, updateShadow } = shadowNode([
    [small, geometry(0.01)],
  ]);
  const filter = new FarCasterFilter();
  filter.install(node);
  updateShadow();
  assertEquals(drawn, [small]);
  assertStrictEquals(seenInside[0], shadowFunction, "the original render runs untouched");
  assertEquals(filter.skipped, 0);
});

Deno.test("the far filter restores the shadow function when the render throws", () => {
  const host = new FakeHost();
  const shadowFunction: RenderObjectFunction = () => {};
  const node: WrappableShadowNode = {
    renderShadow() {
      throw new Error("lost device");
    },
  };
  const filter = new FarCasterFilter();
  filter.install(node);
  filter.minRadiusM = 1;
  host.current = shadowFunction;
  assertThrows(() => node.renderShadow({ renderer: host }), Error, "lost device");
  assertStrictEquals(host.current, shadowFunction);
});
