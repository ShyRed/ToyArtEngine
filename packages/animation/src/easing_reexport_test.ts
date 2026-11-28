import { assertStrictEquals } from "@std/assert";
import * as core from "@toyart/core";
import * as animation from "../mod.ts";
import * as easing from "./easing.ts";

Deno.test("animation re-exports core's easing bindings unchanged", () => {
  assertStrictEquals(animation.ease, core.ease);
  assertStrictEquals(animation.EASE_NAMES, core.EASE_NAMES);
  assertStrictEquals(easing.ease, core.ease);
  assertStrictEquals(easing.EASE_NAMES, core.EASE_NAMES);
  assertStrictEquals(easing.curveIO, core.curveIO);
  assertStrictEquals(easing.easeCurveIO, core.easeCurveIO);
  assertStrictEquals(easing.isEaseName, core.isEaseName);
});
