/**
 * Every e2e test launches Chromium with the same pinned flags (M03 contract §16.3, U12): the demo
 * keeps its own copy (it imports nothing from the sandbox), which must equal `SWIFTSHADER_FLAGS`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { DEMO_SWIFTSHADER_FLAGS } from "../../demo/e2e/browser_flags.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";

Deno.test("the demo e2e launches Chromium with the sandbox's pinned SwiftShader flags", () => {
  assertEquals(DEMO_SWIFTSHADER_FLAGS, SWIFTSHADER_FLAGS);
});
