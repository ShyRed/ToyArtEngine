/**
 * `@toyart/engine/testing`: the Game test kit's TS half (M16 contract §19.1, QA-16, ADR 0107), an
 * opt-in entry for Game tests: `createTestWorld()` builds a headless Game with input injection,
 * Tick stepping and event capture; `createTestRoom()` (M24 §6.2, QA-25) puts several of them in
 * one Room of a fake realtime server on one fake clock, with seeded network conditions. Its C#
 * half is `RoomFixture` in the `ToyArtEngine.Testing` package.
 *
 * Tests only: every Test World carries {@link ENGINE_TESTING_MARKER}, and `check:bundle` fails a
 * production chunk that contains it (M24 §2.3).
 *
 * Guide: docs/game-testing.md.
 *
 * @module
 */

export type { TestWorld, TestWorldOptions } from "./src/testing/create_test_world.ts";
export { createTestWorld } from "./src/testing/create_test_world.ts";
export type {
  NetworkConditions,
  TestRoom,
  TestRoomOptions,
} from "./src/testing/create_test_room.ts";
export { createTestRoom } from "./src/testing/create_test_room.ts";
export { ENGINE_TESTING_MARKER } from "./src/testing/engine_testing_marker.ts";
