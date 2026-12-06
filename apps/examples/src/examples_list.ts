/**
 * Every example of the examples app, in the order the list page shows them (M16 contract §21):
 * one per Gameplay Kit feature, plus the default Screens.
 *
 * @module
 */

import type { ExampleDefinition } from "./define_example.ts";
import { buildModeExample } from "./examples/build_mode.ts";
import { checkpointsExample } from "./examples/checkpoints.ts";
import { collectiblesExample } from "./examples/collectibles.ts";
import { decalsExample } from "./examples/decals.ts";
import { defaultScreensExample } from "./examples/default_screens.ts";
import { dialogueExample } from "./examples/dialogue.ts";
import { healthAndDamageExample } from "./examples/health_and_damage.ts";
import { interactablesExample } from "./examples/interactables.ts";
import { logicWiringExample } from "./examples/logic_wiring.ts";
import { npcSteeringExample } from "./examples/npc_steering.ts";
import { pathfindingExample } from "./examples/pathfinding.ts";
import { platformerEnemiesExample } from "./examples/platformer_enemies.ts";
import { spawnersExample } from "./examples/spawners.ts";
import { worldTransformationExample } from "./examples/world_transformation.ts";

/** Every example, in list order. */
export const EXAMPLES: readonly ExampleDefinition[] = [
  interactablesExample,
  collectiblesExample,
  checkpointsExample,
  logicWiringExample,
  healthAndDamageExample,
  npcSteeringExample,
  pathfindingExample,
  spawnersExample,
  platformerEnemiesExample,
  dialogueExample,
  buildModeExample,
  worldTransformationExample,
  decalsExample,
  defaultScreensExample,
];

/** The example named `name` (the `?example=` value), or undefined. */
export function exampleNamed(name: string): ExampleDefinition | undefined {
  return EXAMPLES.find((example) => example.name === name);
}
