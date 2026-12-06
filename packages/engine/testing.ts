/**
 * `@toyart/engine/testing`: the Game test kit's TS half (M16 contract §19.1, QA-16, ADR 0107), an
 * opt-in entry for Game tests: `createTestWorld()` builds a headless Game with input injection,
 * Tick stepping and event capture. Its C# half is `RoomFixture` in the `ToyArtEngine.Testing`
 * package.
 *
 * Guide: docs/game-testing.md.
 *
 * @module
 */

export type { TestWorld, TestWorldOptions } from "./src/testing/create_test_world.ts";
export { createTestWorld } from "./src/testing/create_test_world.ts";
