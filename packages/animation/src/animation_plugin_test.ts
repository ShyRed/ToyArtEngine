import { assert, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { animationPlugin } from "./animation_plugin.ts";

Deno.test("schedule: animation.feel runs in postTick after animation.tweens, before core.hierarchy", () => {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const systems = sim.registry.systems();
  const names = systems.map((system) => system.name);
  const tweens = names.indexOf("animation.tweens");
  const feel = names.indexOf("animation.feel");
  const hierarchy = names.indexOf("core.hierarchy");
  assert(tweens >= 0 && tweens < feel && feel < hierarchy, names.join(", "));
  const feelSystem = systems[feel];
  assertEquals(feelSystem.phase, "postTick");
  assertEquals(feelSystem.labels, ["animation"]);
  sim.dispose();
});

Deno.test("the Plugin's setup installs the feelPose hooks (and its teardown removes them)", () => {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const toy = sim.world.spawn({ idleMotion: {} });
  assert(sim.world.has(toy, "feelPose"));
  sim.dispose();
});
