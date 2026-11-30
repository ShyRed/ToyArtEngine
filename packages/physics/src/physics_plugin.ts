/**
 * Plugin "physics" (PHY-01; M02 contract §4.1, §4.9, §4.11): the physics Components, events and
 * Resource, the five Systems in their final schedule, and the async `load` that creates the
 * backend.
 *
 * `createPhysicsPlugin(o)` is `createPhysicsPluginWithBackend(o, createRapierBackend)`; tests inject
 * the fake backend or a failing factory through `createPhysicsPluginWithBackend` (re-exported by
 * `testing/physics_test_plugin.ts`), never through a public option.
 *
 * @module
 */

import { definePlugin, defineResource, isToyArtError, type Plugin, type World } from "@toyart/core";
import { createRapierBackend } from "./backend/rapier_backend.ts";
import type { PhysicsBackendFactory } from "./backend/physics_backend.ts";
import { CharacterJumped, CharacterLanded } from "./character_events.ts";
import { CharacterController } from "./components/character_controller.ts";
import { CharacterIntent } from "./components/character_intent.ts";
import { CharacterState } from "./components/character_state.ts";
import { Collider } from "./components/collider.ts";
import { Joint } from "./components/joint.ts";
import { PlatformPath } from "./components/platform_path.ts";
import { RigidBody } from "./components/rigid_body.ts";
import {
  ContactEnded,
  ContactImpact,
  ContactStarted,
  TriggerEntered,
  TriggerExited,
} from "./contact_events.ts";
import { physicsErrors } from "./physics_errors.ts";
import { type PhysicsOptions, resolvePhysicsOptions } from "./physics_options.ts";
import { PhysicsWorldState } from "./physics_world_state.ts";
import { controllerSystem } from "./systems/controller_system.ts";
import { debugSystem } from "./systems/debug_system.ts";
import { debugWhileHeldSystem } from "./debug/debug_while_held.ts";
import { stepSystem } from "./systems/step_system.ts";
import { syncSystem } from "./systems/sync_system.ts";
import { writebackSystem } from "./systems/writeback_system.ts";

const PLUGIN_DOC =
  "Rapier 3D physics: rigid bodies, colliders, Collision Layers, queries, trigger and contact events, Character Controllers, moving and one-way platforms, joints.";

/**
 * Plugin "physics": Components rigidBody, collider, characterController, characterState,
 * characterIntent, platformPath, joint; Resource "physics"; the events of §4.8; Systems of §4.9.
 * Options are validated eagerly (every problem at once, TAE6003), so createGame throws before
 * anything runs. `load` imports and initializes Rapier and creates the Rapier World; when the
 * import or `init` fails, `load` rejects with TAE6002 (`cause` = the original error).
 */
export function createPhysicsPlugin(options?: PhysicsOptions): Plugin {
  return createPhysicsPluginWithBackend(options, createRapierBackend);
}

/**
 * Internal: the physics Plugin with an injected backend factory (M02 contract §16.2). Production
 * code uses {@link createPhysicsPlugin}; tests import it from `testing/physics_test_plugin.ts`.
 */
export function createPhysicsPluginWithBackend(
  options: PhysicsOptions | undefined,
  createBackend: PhysicsBackendFactory,
): Plugin {
  const resolved = resolvePhysicsOptions(options);
  const PhysicsResource = defineResource("physics", {
    doc: "The physics World: readiness, layers, gravity, stats, queries, settle and reset.",
    create: (world): PhysicsWorldState => new PhysicsWorldState(resolved, world),
  });
  return definePlugin({
    name: "physics",
    doc: PLUGIN_DOC,
    components: [
      RigidBody,
      Collider,
      CharacterController,
      CharacterState,
      CharacterIntent,
      PlatformPath,
      Joint,
    ],
    resources: [PhysicsResource],
    events: [
      TriggerEntered,
      TriggerExited,
      ContactStarted,
      ContactEnded,
      ContactImpact,
      CharacterLanded,
      CharacterJumped,
    ],
    systems: {
      sync: syncSystem,
      controllers: controllerSystem,
      step: stepSystem,
      writeback: writebackSystem,
      debugDraw: debugSystem,
      debugHeld: debugWhileHeldSystem,
    },
    setup(world, ctx) {
      const state = physicsState(world);
      state.log = ctx.log;
      return () => state.detach();
    },
    async load(world, ctx) {
      const state = physicsState(world);
      const fixedDelta = world.resource("time").fixedDelta;
      let backend;
      try {
        backend = await createBackend(resolved, fixedDelta);
      } catch (cause) {
        if (isToyArtError(cause, "TAE6002")) throw cause;
        throw physicsErrors.rapierLoadFailed({
          reason: cause instanceof Error ? cause.message : String(cause),
          cause,
        });
      }
      // The Game may have been stopped while Rapier loaded: free what was just created.
      if (state.disposed) {
        backend.dispose();
        return;
      }
      state.attach(backend, ctx.log);
    },
  });
}

/** The `physics` Resource of this World as the Plugin's own state type. */
function physicsState(world: World): PhysicsWorldState {
  return world.resource("physics") as PhysicsWorldState;
}
