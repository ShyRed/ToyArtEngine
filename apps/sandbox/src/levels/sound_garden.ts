/**
 * Plugin "sandboxSoundGarden" (M14 §17.1): the gameplay of the sound garden
 * (`content/levels/sound-garden.level.json`, `?level=soundGarden`).
 *
 * - KeyB (Action `soundGardenDrop`) drops the three pedestal toys again from
 *   {@link DEFAULT_DROP_HEIGHT_M} above their pedestals: each lands with its own Surface sound
 *   (felt thump, wood clack, plastic click), louder the higher it falls.
 * - Resource `soundGarden` lets tests and the console ask for a drop from any height
 *   (`requestDrop(3)`) or topple the block tower (`requestTopple()`); the System carries them out at
 *   the next Tick.
 *
 * Every pedestal toy has a `name` (`drop-felt`, `drop-wood`, `drop-plastic`), so the e2e tests find
 * them with `__toyart.find({ name })`. In other Levels the System finds no toys and does nothing.
 *
 * @module
 */

import {
  definePlugin,
  defineResource,
  defineSystem,
  explode,
  type ResourceData,
  teleport,
  type Vec3,
  type World,
} from "@toyart/engine";
import type {} from "../sandbox_input.ts"; // the soundGardenDrop Action

/** The pedestal toys' `name` values, felt, wood and plastic. */
export const DROP_TOY_NAMES = ["drop-felt", "drop-wood", "drop-plastic"] as const;

/** Height of a pedestal's top above the lawn, m (the Level's pedestals are 0.6 m boxes). */
export const PEDESTAL_TOP_Y = 0.6;

/** Half the edge of a pedestal toy, m (0.4 m cubes). */
const TOY_HALF_SIZE = 0.2;

/** Drop height of KeyB: the toy's underside this far above its pedestal, m. */
export const DEFAULT_DROP_HEIGHT_M = 1;

/** Where the block tower stands (the deck's center) and how hard the topple pushes. */
export const TOWER_TOPPLE = {
  center: { x: -0.6, y: 0.6, z: -6 } as Readonly<Vec3>,
  radius: 4,
  impulse: 0.6,
} as const;

/** What the Resource holds between a request and the next Tick. */
export interface SoundGardenState {
  /** Pending drop height, m; 0 = none. */
  pendingDropM: number;
  /** True when a topple was requested. */
  pendingTopple: boolean;
  /** Drops carried out so far (tests wait on it). */
  drops: number;
  /** Asks for a drop of the pedestal toys from `heightM` above their pedestals (0.1..10). */
  requestDrop(heightM: number): void;
  /** Asks for the block tower to be pushed over. */
  requestTopple(): void;
}

/** Resource "soundGarden": drop and topple requests of the sound garden. */
export const SoundGarden = defineResource("soundGarden", {
  doc:
    "Sound garden requests: requestDrop(heightM) drops the pedestal toys, requestTopple() pushes the tower over (next Tick).",
  create: (): SoundGardenState => {
    const state: SoundGardenState = {
      pendingDropM: 0,
      pendingTopple: false,
      drops: 0,
      requestDrop(heightM: number) {
        if (!Number.isFinite(heightM) || heightM < 0.1 || heightM > 10) {
          throw new RangeError(`requestDrop: height ${heightM} is outside 0.1..10 m`);
        }
        state.pendingDropM = heightM;
      },
      requestTopple() {
        state.pendingTopple = true;
      },
    };
    return state;
  },
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    soundGarden: ResourceData<typeof SoundGarden>;
  }
}

/**
 * Teleports every pedestal toy of the current Level to `heightM` above its pedestal, upright and
 * at rest; returns how many it moved. The pedestal is straight below the toy (same x and z).
 */
export function dropPedestalToys(world: World, heightM: number): number {
  let moved = 0;
  for (const entity of world.entities) {
    const name = entity.name?.value;
    if (name === undefined || !(DROP_TOY_NAMES as readonly string[]).includes(name)) continue;
    const position = entity.transform?.position;
    if (position === undefined) continue;
    teleport(world, entity.id, {
      x: position.x,
      y: PEDESTAL_TOP_Y + heightM + TOY_HALF_SIZE,
      z: position.z,
    }, { rotation: { x: 0, y: 0, z: 0, w: 1 } });
    moved++;
  }
  return moved;
}

/** Carries out KeyB and the Resource's requests. */
const soundGardenRequests = defineSystem({
  doc:
    "KeyB (soundGardenDrop) or soundGarden.requestDrop(h) drops the pedestal toys; requestTopple() pushes the block tower over.",
  run(world) {
    const garden = world.resource("soundGarden");
    let height = garden.pendingDropM;
    if (height === 0 && world.resource("input").pressed("soundGardenDrop")) {
      height = DEFAULT_DROP_HEIGHT_M;
    }
    if (height > 0) {
      garden.pendingDropM = 0;
      if (dropPedestalToys(world, height) > 0) garden.drops += 1;
    }
    if (garden.pendingTopple) {
      garden.pendingTopple = false;
      explode(world, TOWER_TOPPLE.center, {
        radius: TOWER_TOPPLE.radius,
        impulse: TOWER_TOPPLE.impulse,
      });
    }
  },
});

/** Plugin "sandboxSoundGarden": the sound garden's drop key and test requests. */
export const sandboxSoundGarden = definePlugin({
  name: "sandboxSoundGarden",
  doc: "The sound garden: KeyB drops the pedestal toys again; requests for tests and the console.",
  resources: [SoundGarden],
  systems: { soundGardenRequests },
});
