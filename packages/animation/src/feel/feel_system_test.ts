import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createSimulation,
  definePlugin,
  defineSystem,
  type Entity,
  hashWorld,
  type Plugin,
  type Simulation,
  type World,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { animationPlugin } from "../animation_plugin.ts";
import { FEEL_COMPONENT_NAMES } from "./feel_components.ts";
import { simulationWith200FeelToys } from "./feel_perf_fixture.ts";
import { createFeelProfile } from "./feel_profile.ts";
import { playCutout, squash, type SquashKind } from "./feel_triggers.ts";
import { bobLiftM, IDLE_PICK, pickInRange, pulseScale } from "./idle_curve.ts";
import { wobblePitchDeg } from "./cutout_curves.ts";
import { impactScaleY, squashDurationS } from "./squash_curve.ts";

const DT = 1 / 60;

/** A Plugin whose tick System runs `drive` every Tick. */
function driver(drive: (world: World, tick: number) => void): Plugin {
  return definePlugin({
    name: "feelDriver",
    systems: {
      drive: defineSystem({
        phase: "tick",
        run(world, ctx) {
          drive(world, ctx.time.tick);
        },
      }),
    },
  });
}

/** Triggers `kind` on `target` at Tick `at`. */
function triggerAt(target: () => Entity, kind: SquashKind, at: number, intensity = 1): Plugin {
  return driver((world, tick) => {
    if (tick === at) squash(world, target(), kind, intensity);
  });
}

function feelPoseOf(sim: Simulation, entity: Entity) {
  const pose = sim.world.get(entity.id)?.feelPose;
  assert(pose !== undefined, "feelPose");
  return pose;
}

Deno.test("feelPose is added with the first feel Component and removed with the last", () => {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const world = sim.world;
  const toy = world.spawn({ transform: {}, lean: {}, jiggle: {} });
  assert(world.has(toy, "feelPose"), "added at once outside phases (Level spawn)");
  const plain = world.spawn({ transform: {} });
  assert(!world.has(plain, "feelPose"));
  world.remove(toy, "lean");
  assert(world.has(toy, "feelPose"), "jiggle is still there");
  world.remove(toy, "jiggle");
  assert(!world.has(toy, "feelPose"));
  world.despawn(world.spawn({ squash: {} }));
  sim.dispose();
});

Deno.test("squash() inside a Tick adds squash and, at the flush, feelPose", () => {
  let target: Entity | undefined = undefined;
  const sim = createSimulation({
    plugins: [animationPlugin, triggerAt(() => target!, "jump", 0)],
  });
  target = sim.world.spawn({ transform: {} });
  sim.step(1);
  assert(sim.world.has(target, "squash"));
  assert(sim.world.has(target, "feelPose"));
  sim.step(1);
  assertEquals(feelPoseOf(sim, target).pivot, "center");
  sim.dispose();
});

Deno.test("composition: positions add, scales multiply, in the fixed layer order", () => {
  let toy: Entity | undefined = undefined;
  const sim = createSimulation({
    plugins: [animationPlugin, triggerAt(() => toy!, "impact", 20)],
  });
  toy = sim.world.spawn({
    transform: {},
    idleMotion: { breath: false, bob: true, pulse: true, phase: 0.2 },
    cutoutMotion: { phase: 0.2 },
    squash: {},
  });
  sim.step(30);
  // Without the style Plugin the feel uses the Diorama profile.
  const profile = createFeelProfile();
  const idle = profile.idle;
  const tick = 29;
  const t = tick * DT;
  const bob = bobLiftM(
    pickInRange(idle.bobM, 0.2, IDLE_PICK.bobAmplitude),
    1,
    pickInRange(idle.bobPeriodS, 0.2, IDLE_PICK.bobPeriod),
    t,
    0.2,
  );
  const pulse = pulseScale(idle.pulseAmount, 1, idle.pulseHz, t, 0.2);
  const impact = impactScaleY(profile.squash.impact, 0.6, 1, 1, (tick - 20) * DT);
  const pose = feelPoseOf(sim, toy);
  assertAlmostEquals(pose.position.y, bob, 1e-9);
  assertAlmostEquals(pose.scale.y, pulse * impact, 1e-9);
  assertAlmostEquals(pose.scale.x, pulse / Math.sqrt(impact), 1e-9);
  assertAlmostEquals(pose.rotationDeg.x, wobblePitchDeg(profile.cutout, 1, t, 0.2), 1e-9);
  assertEquals(pose.pivot, "center");
  sim.dispose();
});

for (
  const [name, plugins, low] of [
    ["Diorama (no style Plugin)", [], 0.82],
    ["Storybook", [createStylePlugin({ style: "storybook" })], 0.7],
    [
      "Storybook with reduceMotion's motionScale 0.5",
      [createStylePlugin({ style: "storybook", overrides: [{ animation: { motionScale: 0.5 } }] })],
      0.85,
    ],
  ] as const
) {
  Deno.test(`a full-speed landing squashes to the profile amount: ${name}`, () => {
    let toy: Entity | undefined = undefined;
    const sim = createSimulation({
      plugins: [...plugins, animationPlugin, triggerAt(() => toy!, "land", 10)],
    });
    toy = sim.world.spawn({ transform: {}, squash: {} });
    sim.step(11);
    const ys: number[] = [];
    for (let i = 0; i < 14; i++) {
      const pose = feelPoseOf(sim, toy);
      ys.push(pose.scale.y);
      assertAlmostEquals(pose.scale.x, 1 / Math.sqrt(pose.scale.y), 1e-9);
      assertEquals(pose.pivot, "base");
      sim.step(1);
    }
    assertAlmostEquals(Math.min(...ys), low, 0.01);
    // 0.23 s = 13.8 Ticks after the trigger: back at rest.
    assertEquals(feelPoseOf(sim, toy).scale.y, 1);
    sim.dispose();
  });
}

Deno.test("reduceMotion's motionScale 0.5 halves the collectible spin", () => {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "storybook", overrides: [{ animation: { motionScale: 0.5 } }] }),
      animationPlugin,
    ],
  });
  const gear = sim.world.spawn({ transform: {}, idleMotion: { breath: false, spin: true } });
  sim.step(60);
  assertAlmostEquals(feelPoseOf(sim, gear).rotationDeg.y, 112.5, 1e-6);
  sim.dispose();
});

Deno.test("airborne stretch follows vertical velocity and a landing resets it at once", () => {
  let velocityY = 3;
  let landNow = false;
  let toy: Entity | undefined = undefined;
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "storybook" }),
      animationPlugin,
      driver((world) => {
        toy!.transform!.position.y += velocityY * DT;
        if (landNow) squash(world, toy!, "land", 1);
        landNow = false;
      }),
    ],
  });
  toy = sim.world.spawn({ transform: { position: { x: 0, y: 5, z: 0 } }, squash: {} });
  sim.step(40);
  assertAlmostEquals(feelPoseOf(sim, toy).scale.y, 1.08, 0.005);
  assertEquals(feelPoseOf(sim, toy).pivot, "center");
  velocityY = -5;
  sim.step(40);
  assertAlmostEquals(feelPoseOf(sim, toy).scale.y, 1.1, 0.005);
  velocityY = 0;
  landNow = true;
  sim.step(1);
  assertEquals(sim.world.get(toy.id)?.squash?.airStretch, 1);
  assertEquals(feelPoseOf(sim, toy).scale.y, 1);
  assertEquals(feelPoseOf(sim, toy).pivot, "base");
  sim.dispose();
});

Deno.test("lean tips forward into full-speed movement, in the Entity's local frame", () => {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "storybook" }),
      animationPlugin,
      driver((world) => {
        for (const entity of world.query({ with: ["lean", "transform"] })) {
          const direction = entity.name?.value === "turned" ? -1 : 0;
          entity.transform.position.x += direction * 7 * DT;
          entity.transform.position.z += (direction === 0 ? -7 : 0) * DT;
        }
      }),
    ],
  });
  const straight = sim.world.spawn({ transform: {}, lean: {} });
  // Yaw +90 deg faces -X (core's yaw convention), moving along its facing.
  const half = Math.SQRT1_2;
  const turned = sim.world.spawn({
    name: { value: "turned" },
    transform: { rotation: { x: 0, y: half, z: 0, w: half } },
    lean: {},
  });
  sim.step(90);
  for (const toy of [straight, turned]) {
    const rotation = feelPoseOf(sim, toy).rotationDeg;
    assertAlmostEquals(rotation.x, -10, 0.05, "runDeg 10 x E 1, top toward the facing (-Z)");
    assertAlmostEquals(rotation.z, 0, 1e-6);
  }
  sim.dispose();
});

Deno.test("follow-through tips a child part back against its parent's acceleration", () => {
  let parent: Entity | undefined = undefined;
  let speed = 0;
  const sim = createSimulation({
    plugins: [
      animationPlugin,
      driver(() => {
        speed += 10 * DT;
        parent!.transform!.position.x += speed * DT;
      }),
    ],
  });
  parent = sim.world.spawn({ transform: {} });
  const ear = sim.world.spawn({
    transform: {},
    parent: { entity: parent.id, position: { x: 0, y: 1, z: 0 } },
    followThrough: {},
  });
  sim.step(30);
  // Acceleration +X: the top of the ear moves to -X, i.e. a positive roll about +Z.
  const rotation = feelPoseOf(sim, ear).rotationDeg;
  assert(rotation.z > 5, `rolled back: ${rotation.z}`);
  sim.dispose();
});

Deno.test("hop lifts a moving toy by hopHeight x E and stays grounded when standing", () => {
  let moving = true;
  let toy: Entity | undefined = undefined;
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "storybook" }),
      animationPlugin,
      driver(() => {
        if (moving) toy!.transform!.position.x += 7 * DT;
      }),
    ],
  });
  toy = sim.world.spawn({ transform: {}, toyLocomotion: { style: "hop" } });
  let top = 0;
  for (let i = 0; i < 60; i++) {
    sim.step(1);
    top = Math.max(top, feelPoseOf(sim, toy).position.y);
  }
  assertAlmostEquals(top, 0.05, 0.002);
  moving = false;
  sim.step(2);
  assertEquals(feelPoseOf(sim, toy).position.y, 0);
  sim.dispose();
});

Deno.test("cutout actions run from their trigger Tick (flip holds 180 deg)", () => {
  let card: Entity | undefined = undefined;
  const sim = createSimulation({
    plugins: [
      animationPlugin,
      driver((world, tick) => {
        if (tick === 5) playCutout(world, card!, "flip");
      }),
    ],
  });
  card = sim.world.spawn({ transform: {}, cutoutMotion: { wobble: false } });
  sim.step(60);
  assertEquals(feelPoseOf(sim, card).rotationDeg.y, 180);
  sim.dispose();
});

Deno.test("feel is deterministic per Tick and independent of step(n) chunking", () => {
  const a = simulationWith200FeelToys();
  const b = simulationWith200FeelToys();
  const chunked = simulationWith200FeelToys();
  const options = { components: FEEL_COMPONENT_NAMES };
  for (let tick = 0; tick < 90; tick++) {
    a.step(1);
    b.step(1);
    assertEquals(hashWorld(a.world, options), hashWorld(b.world, options), `Tick ${tick}`);
  }
  chunked.step(40);
  chunked.step(50);
  assertEquals(hashWorld(chunked.world, options), hashWorld(a.world, options));
  for (const sim of [a, b, chunked]) sim.dispose();
});

Deno.test("feel Components stay out of the default State Hash", () => {
  const move = driver((world) => {
    for (const entity of world.query({ with: ["transform"] })) {
      entity.transform.position.x += DT;
    }
  });
  const withFeel = createSimulation({ plugins: [animationPlugin, move] });
  const without = createSimulation({ plugins: [animationPlugin, move] });
  withFeel.world.spawn({
    transform: {},
    squash: {},
    lean: {},
    toyLocomotion: {},
    idleMotion: { spin: true },
  });
  without.world.spawn({ transform: {} });
  withFeel.step(30);
  without.step(30);
  assertEquals(hashWorld(withFeel.world), hashWorld(without.world));
  for (const sim of [withFeel, without]) sim.dispose();
});

for (const kind of ["land", "jump", "anticipate", "impact"] as const) {
  Deno.test(`a ${kind} squash runs exactly squashDurationS, then the pose is at rest`, () => {
    let toy: Entity | undefined = undefined;
    const sim = createSimulation({
      plugins: [animationPlugin, triggerAt(() => toy!, kind, 0)],
    });
    toy = sim.world.spawn({ transform: {}, squash: { airborne: false } });
    const duration = squashDurationS(kind, createFeelProfile().squash);
    const lastRunningTick = Math.ceil(duration / DT - 1e-9) - 1;
    sim.step(lastRunningTick + 1);
    const running = feelPoseOf(sim, toy);
    assert(running.scale.y !== 1 || running.rotationDeg.x !== 0, "still running");
    sim.step(1);
    const rest = feelPoseOf(sim, toy);
    assertEquals([rest.scale.y, rest.rotationDeg.x, rest.pivot], [1, 0, "base"]);
    sim.dispose();
  });
}

Deno.test("a feel Component added far from the origin starts at rest (no velocity spike)", () => {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const toy = sim.world.spawn({
    transform: { position: { x: 1.5, y: 1.5, z: 1.5 } },
    lean: {},
    jiggle: {},
    squash: {},
    followThrough: {},
    toyLocomotion: {},
  });
  sim.step(1);
  const pose = feelPoseOf(sim, toy);
  assertEquals([pose.position.y, pose.rotationDeg.x, pose.rotationDeg.z], [0, 0, 0]);
  assertEquals([pose.scale.x, pose.scale.y, pose.scale.z], [1, 1, 1]);
  sim.dispose();
});
