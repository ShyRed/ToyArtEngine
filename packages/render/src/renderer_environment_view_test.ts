/**
 * `renderer.environment` on the facade (M21 contract §5): a weight written while a backend runs
 * reaches that backend and every later one (Device Loss Recovery, `stop()`/`start()`).
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { RenderBackend } from "./backend/render_backend.ts";
import { createDetachedEnvironment } from "./renderer_visual_defaults.ts";
import { RendererFacade } from "./renderer_facade.ts";

/** A backend stand-in with only an environment. */
function backendWithEnvironment(): RenderBackend {
  return { environment: createDetachedEnvironment() } as unknown as RenderBackend;
}

Deno.test("environment: a weight set on a running backend survives a backend replacement", () => {
  const renderer = new RendererFacade("high", 1);
  const first = backendWithEnvironment();
  renderer.backendInstance = first;
  renderer.environment.weight = 0;
  assertEquals(first.environment!.weight, 0, "the live backend draws with it");
  renderer.backendInstance = null; // the lost backend is detached
  assertEquals(renderer.environment.weight, 0);
  const recovered = backendWithEnvironment();
  renderer.backendInstance = recovered;
  assertEquals(recovered.environment!.weight, 0, "the recovered backend keeps the weight");
  assertEquals(renderer.environment.weight, 0);
});

Deno.test("environment: the object stays the same across backends and reads the live one", () => {
  const renderer = new RendererFacade("high", 1);
  const before = renderer.environment;
  const backend = backendWithEnvironment();
  (backend.environment as { mapSize: number }).mapSize = 256;
  renderer.backendInstance = backend;
  assertStrictEquals(renderer.environment, before);
  assertEquals(renderer.environment.mapSize, 256);
});
