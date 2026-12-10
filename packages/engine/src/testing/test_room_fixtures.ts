/**
 * Shared setup of the `createTestRoom` tests (not a test file): a code Level with ground, a
 * platformer Player Character and one transferable networked crate, and lookups of Remote Copies
 * and positions.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import { defineLevel } from "@toyart/world";
import type { TestWorld, TestWorldOptions } from "./create_test_world.ts";
import { platformerPlayer } from "./test_levels.ts";

/** The Stable ID of the networked crate of {@link roomWorld}. */
export const CRATE = "room-crate";

/** The code Level every client of a Test Room loads (its Room is that Level's). */
export const ROOM_LEVEL = defineLevel({
  name: "testRoomYard",
  entities: [
    {
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 80, y: 1, z: 20 } } },
    },
    platformerPlayer(),
    {
      uid: { value: CRATE },
      transform: { position: { x: 2, y: 0.5, z: 3 } },
      rigidBody: { kind: "dynamic" },
      collider: { shape: { kind: "box", size: { x: 0.6, y: 0.6, z: 0.6 } } },
      networked: { simulation: "delegated", transferable: true },
    },
  ],
});

/** `TestWorldOptions` with {@link ROOM_LEVEL}. */
export function roomWorld(): TestWorldOptions {
  return { levels: { testRoomYard: ROOM_LEVEL }, level: "testRoomYard" };
}

/** The Entity of `owner`'s Remote Copy (its Player Character) in `client`, or null. */
export function remoteCopyOf(client: TestWorld, owner: number): EntityId | null {
  // createTestWorld loaded the automation object (M24 §5.1).
  const copy = client.game.automation!.room.entities().find((entry) =>
    entry.remote && entry.owner === owner && entry.stableId === "" && entry.entity !== null
  );
  return copy?.entity ?? null;
}

/** The x of an Entity's transform. */
export function xOf(client: TestWorld, entity: EntityId): number {
  const transform = client.world.get(entity)?.transform;
  if (transform === undefined) throw new Error(`Entity ${entity} has no transform`);
  return transform.position.x;
}
