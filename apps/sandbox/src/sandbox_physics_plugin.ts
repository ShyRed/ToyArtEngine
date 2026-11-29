/**
 * Plugin "sandboxPhysics" (M02 contract §11.1): the gameplay of the sandbox's physics Levels.
 *
 * - Digit1..Digit8 (the level Actions of `sandbox_input.ts`) request a Level switch, which runs at
 *   the next Tick boundary (`world.resource("level").request`); Digit8 requests the Level document
 *   `level.assets-demo` by Asset ID (M04 §14.6).
 * - A Player Character touching a gear collects it (despawn, `sandboxProgress.gears`, haptic
 *   "tick").
 * - A Player Character touching the goal, the toy-bin bumper (an `explode()` in the bin) or the pond.
 * - A landing faster than 4 m/s rumbles (haptic "thud").
 * - A Player Character that falls out of the Level is teleported back to its `respawn` point.
 *
 * Every System reads only Tick-latched input and physics events, so a recording replays to the same
 * State Hash headless and in a browser.
 *
 * @module
 */

import {
  definePlugin,
  defineSystem,
  type EntityId,
  explode,
  type LevelSource,
  teleport,
  type World,
} from "@toyart/engine";
import { Bumper, Gear, Goal, Pond, Respawn, SandboxProgress } from "./physics_components.ts";
import { sandboxLevelSource } from "./levels/levels_by_name.ts";

/** Landings faster than this rumble the gamepad (m/s). */
export const LANDING_RUMBLE_SPEED = 4;

/** The level Actions and the Level each one loads. */
const LEVEL_ACTIONS = [
  ["levelHello", "hello"],
  ["levelPlatformer", "platformerCourse"],
  ["levelYard", "topdownYard"],
  ["levelPark", "thirdpersonPark"],
  ["levelReferenceDiorama", "referenceDiorama"],
  ["levelReferenceStorybook", "referenceStorybook"],
  ["levelPlatformerStorybook", "platformerStorybook"],
  ["levelAssetsDemo", "assetsDemo"],
] as const;

/** Requests the Level of a pressed level Action (the switch runs after this Tick). */
const switchLevel = defineSystem({
  doc:
    "Digit1..Digit8 request the hello Level, the course, the yard, the park, the two reference Levels, the Storybook course or the assets demo (by Asset ID).",
  run(world) {
    const input = world.resource("input");
    for (const [action, name] of LEVEL_ACTIONS) {
      if (!input.pressed(action)) continue;
      const level: LevelSource | undefined = sandboxLevelSource(name);
      if (level !== undefined) world.resource("level").request(level);
      return;
    }
  },
});

/** True when `id` is a live Entity driven by this Game's Actions. */
function isPlayer(world: World, id: EntityId | null): boolean {
  return id !== null && world.get(id)?.playerInput !== undefined;
}

/** Collects gears a Player Character touches. */
const collectGears = defineSystem({
  doc: "A Player Character touching a gear collects it: despawn, count, haptic tick.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      const gear = hit.trigger === null ? undefined : world.get(hit.trigger);
      if (gear?.gear === undefined || gear.gear.collected || !isPlayer(world, hit.other)) continue;
      gear.gear.collected = true;
      world.despawn(gear);
      world.resource("sandboxProgress").gears += 1;
      world.resource("haptics").play("tick");
    }
  },
});

/** Goal, bumper and pond reactions. */
const triggerZones = defineSystem({
  doc: "A Player Character touching the goal, the bumper (explode in the toy bin) or the pond.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    const progress = world.resource("sandboxProgress");
    for (const hit of events.read("triggerEntered")) {
      const zone = hit.trigger === null ? undefined : world.get(hit.trigger);
      if (zone === undefined || !isPlayer(world, hit.other)) continue;
      if (zone.goal !== undefined) progress.goalReached = true;
      if (zone.bumper !== undefined) {
        progress.bumps += 1;
        explode(world, zone.bumper.center, {
          radius: zone.bumper.radius,
          impulse: zone.bumper.impulse,
        });
        world.resource("haptics").play("buzz");
      }
      if (zone.pond !== undefined) {
        progress.splashes += 1;
        world.resource("haptics").play("buzz");
      }
    }
  },
});

/** Rumbles on hard landings. */
const landingRumble = defineSystem({
  doc: `A landing faster than ${LANDING_RUMBLE_SPEED} m/s plays the haptic thud.`,
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["characterLanded"],
  run(world, { events }) {
    for (const landed of events.read("characterLanded")) {
      if (landed.speed > LANDING_RUMBLE_SPEED) world.resource("haptics").play("thud");
    }
  },
});

/** Teleports fallen Player Characters back to their respawn point. */
const respawn = defineSystem({
  doc: "A Player Character below respawn.belowY is teleported back to respawn.position.",
  queries: { players: { with: ["transform", "respawn"] } },
  run(world, { queries }) {
    for (const player of queries.players) {
      if (player.transform.position.y >= player.respawn.belowY) continue;
      teleport(world, player.id, player.respawn.position);
    }
  },
});

/** Plugin "sandboxPhysics": Level switching, gears, goal, bumper, pond, landing rumble, respawn. */
export const sandboxPhysics = definePlugin({
  name: "sandboxPhysics",
  doc:
    "Gameplay of the sandbox's physics Levels: Level switching, gears, goal, bumper, landing rumble.",
  components: [Gear, Bumper, Goal, Pond, Respawn],
  resources: [SandboxProgress],
  systems: { switchLevel, respawn, collectGears, triggerZones, landingRumble },
});
