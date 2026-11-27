import { assertEquals } from "@std/assert";
import { isLayerVisible, LAYER_CULL_DISTANCE } from "./layer_culling.ts";

Deno.test("LAYER_CULL_DISTANCE: decor 60 m, props 150 m, editor and debug unlimited", () => {
  assertEquals(LAYER_CULL_DISTANCE.decor, 60);
  assertEquals(LAYER_CULL_DISTANCE.props, 150);
  assertEquals(LAYER_CULL_DISTANCE.editor, Infinity);
  assertEquals(LAYER_CULL_DISTANCE.debug, Infinity);
});

Deno.test("isLayerVisible: decor is visible up to 60 m inclusive", () => {
  assertEquals(isLayerVisible("decor", 0, false), true);
  assertEquals(isLayerVisible("decor", 60, false), true);
  assertEquals(isLayerVisible("decor", 60.01, false), false);
});

Deno.test("isLayerVisible: props are visible up to 150 m inclusive", () => {
  assertEquals(isLayerVisible("props", 100, false), true);
  assertEquals(isLayerVisible("props", 150, false), true);
  assertEquals(isLayerVisible("props", 150.01, false), false);
});

Deno.test("isLayerVisible: the debug overlay does not change distance culling of props and decor", () => {
  assertEquals(isLayerVisible("props", 200, true), false);
  assertEquals(isLayerVisible("decor", 30, true), true);
});

Deno.test("isLayerVisible: editor and debug layers show only with the debug overlay, at any distance", () => {
  assertEquals(isLayerVisible("editor", 1, false), false);
  assertEquals(isLayerVisible("debug", 1, false), false);
  assertEquals(isLayerVisible("editor", 10_000, true), true);
  assertEquals(isLayerVisible("debug", 10_000, true), true);
});

Deno.test("isLayerVisible: an unknown (NaN) distance hides props and decor", () => {
  assertEquals(isLayerVisible("props", NaN, false), false);
  assertEquals(isLayerVisible("decor", NaN, false), false);
});
