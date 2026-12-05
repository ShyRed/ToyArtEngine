/**
 * The lifecycle with a fake window and document (M14 contract §3, §19.1): no context before the
 * first gesture, suspend and resume on visibility, retries until running.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createFakeLifecycleEnvironment } from "../../testing.ts";
import type { AudioState } from "../audio_types.ts";
import { AudioLifecycle } from "./audio_lifecycle.ts";

/** A started lifecycle over a fake environment, recording its states. */
function setup(resumes = true) {
  const environment = createFakeLifecycleEnvironment({ resumes });
  const lifecycle = new AudioLifecycle(environment);
  const states: AudioState[] = [];
  lifecycle.onStateChange((state) => states.push(state));
  lifecycle.start();
  return { environment, lifecycle, states };
}

Deno.test("no environment or no context constructor means unavailable", () => {
  assertEquals(new AudioLifecycle(null).state, "unavailable");
  const environment = createFakeLifecycleEnvironment();
  const lifecycle = new AudioLifecycle({ ...environment, createContext: null });
  lifecycle.start();
  assertEquals(lifecycle.state, "unavailable");
  assertEquals(environment.window.count("pointerdown"), 0);
});

Deno.test("no context exists before the first gesture", () => {
  const { environment, lifecycle } = setup();
  assertEquals(lifecycle.state, "locked");
  assertEquals(environment.contexts.length, 0);
  assertEquals(environment.window.count("pointerdown"), 1);
  assertEquals(environment.window.count("keydown"), 1);
  assertEquals(environment.window.count("touchend"), 1);
  // Visibility changes before the unlock are ignored.
  environment.setVisibility("hidden");
  environment.setVisibility("visible");
  assertEquals(lifecycle.state, "locked");
  assertEquals(environment.contexts.length, 0);
});

Deno.test("the first gesture creates and resumes one context; running once the runtime loaded", () => {
  const { environment, lifecycle, states } = setup();
  let created = 0;
  lifecycle.onContext(() => created++);
  environment.gesture("keydown");
  assertEquals(environment.contexts.length, 1);
  assertEquals(created, 1);
  assertEquals(environment.contexts[0].resumeCalls, 1);
  assertEquals(lifecycle.state, "starting", "context runs, runtime not loaded yet");
  assertEquals(environment.window.count("pointerdown"), 0, "listeners removed once running");
  lifecycle.setRuntimeReady();
  assertEquals(lifecycle.state, "running");
  environment.gesture();
  assertEquals(environment.contexts.length, 1);
  assertEquals(states, ["starting", "running"]);
});

Deno.test("hidden suspends the context, visible resumes it", () => {
  const { environment, lifecycle } = setup();
  lifecycle.setRuntimeReady();
  environment.gesture();
  const context = environment.contexts[0];
  environment.setVisibility("hidden");
  assertEquals(lifecycle.state, "suspended");
  assertEquals(context.state, "suspended");
  assertEquals(context.suspendCalls, 1);
  environment.setVisibility("visible");
  assertEquals(context.state, "running");
  assertEquals(lifecycle.state, "running");
});

Deno.test("a refused resume is retried on the next gesture until the context runs", () => {
  const { environment, lifecycle } = setup(false);
  lifecycle.setRuntimeReady();
  environment.gesture();
  const context = environment.contexts[0];
  assertEquals(lifecycle.state, "starting");
  assertEquals(environment.window.count("pointerdown"), 1, "listeners stay until running");
  environment.gesture("keydown");
  assertEquals(context.resumeCalls, 2);
  assertEquals(environment.contexts.length, 1);
  context.resumes = true;
  environment.gesture("touchend");
  assertEquals(lifecycle.state, "running");
  assertEquals(environment.window.count("pointerdown"), 0);
});

Deno.test("Safari's interrupted state maps to suspended", () => {
  const { environment, lifecycle } = setup();
  lifecycle.setRuntimeReady();
  environment.gesture();
  environment.contexts[0].setState("interrupted");
  assertEquals(lifecycle.state, "suspended");
  environment.gesture();
  assertEquals(lifecycle.state, "running");
});

Deno.test("dispose removes every listener", () => {
  const { environment, lifecycle } = setup();
  lifecycle.dispose();
  assertEquals(environment.window.count("pointerdown"), 0);
  assertEquals(environment.document.count("visibilitychange"), 0);
});
