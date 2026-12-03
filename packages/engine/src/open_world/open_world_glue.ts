/**
 * The Open World code that only Open World Levels need (M13 §2.1 implementation note (fix)):
 * activation and deactivation (with the real Streaming Rings and frame budget), the hold and
 * the edits. It loads through `import()` ({@link loadOpenWorld} in `open_world_code.ts`) when a Level
 * with `settings.openWorld` is current, so it is not in a Game's eager chunks. The streaming step
 * itself loads with the generation code (`generation_glue.ts`).
 *
 * Internal module.
 *
 * @module
 */

export { deactivate, updateActivation } from "./open_world_activation.ts";
export { holdOpenWorld } from "./open_world_hold.ts";
export { editKitPiece, editTerrain } from "./open_world_edits.ts";
