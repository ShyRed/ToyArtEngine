/**
 * The `characterIntent` Component (M02 contract §5.1): what a Character Controller is asked to do.
 * Pure input data: physics never writes it (invariant P7), so Players, AI, recordings and the future
 * Prediction drive characters through one path.
 *
 * Writing a press: inside a Tick System `intent.jumpPressedTick = ctx.time.tick`; outside phases
 * `intent.jumpPressedTick = game.time.tick` (the Tick that runs next).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** What the character wants: pure input data. */
export const CharacterIntent = defineComponent("characterIntent", {
  doc:
    "What the character wants: pure input data. Written by engine.playerIntent (Entities with playerInput), AI, network and test code. Physics never writes it.",
  authored: false,
  fields: {
    move: field.vec2({
      doc:
        "Stick-like input, length <= 1 (longer is normalized when read). x = right; y = up (platformer, y < -0.5 means down) or forward (planar modes).",
    }),
    moveYawDeg: field.number({
      unit: "deg",
      doc:
        "Yaw of the frame `move` is expressed in (planar modes): the camera yaw for Players, 0 = world axes (move.y+ = -Z).",
    }),
    jump: field.boolean({ doc: "Jump is held (variable jump height, apex hang)." }),
    jumpPressedTick: field.tick({
      doc:
        "Tick in which jump last went down (-1 = never). Each press is used at most once (characterState.jumpConsumedTick).",
    }),
    dashPressedTick: field.tick({
      doc:
        "Tick in which dash last went down (-1 = never). Used at most once (characterState.dashConsumedTick).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    characterIntent: ComponentData<typeof CharacterIntent>;
  }
}
