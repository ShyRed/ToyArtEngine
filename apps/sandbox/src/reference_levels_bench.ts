/**
 * Automated CPU proxy of M03 exit criterion 5 (M03 contract §16.1; report only, `deno task bench`):
 * the per-Tick cost of the reference Levels in a headless Game, with every M03 Tick System running
 * (`style.evaluate` with the Level style, `animation.feel` on the lineup's feel Components, the
 * scheduled particle bursts), steady and during a 2 s style transition. No fps is asserted: the
 * Frame side (`render.style` upload and material writes) is benched by
 * `packages/render/src/backend/style_uniforms_bench.ts`, and the frame rate on a real GPU is
 * `deno task probe:fps`.
 *
 * @module
 */

import type { HeadlessGame } from "@toyart/engine";
import { startSandboxGame } from "../recordings/make_recordings.ts";

/** Ticks of one transition (2 s at 60 Hz). */
const TRANSITION_TICKS = 120;

const diorama = await startSandboxGame("referenceDiorama");
const storybook = await startSandboxGame("referenceStorybook");
const transitioning = await startSandboxGame("referenceDiorama");

/** Steps one Tick, restarting a 2 s transition toward the other preset whenever one finishes. */
function stepWithTransition(game: HeadlessGame): void {
  const style = game.world.resource("style");
  if (!style.transitioning) {
    const target = game.time.tick % (2 * TRANSITION_TICKS) < TRANSITION_TICKS
      ? "storybook"
      : "diorama";
    style.transition(target, { durationS: TRANSITION_TICKS / 60 });
  }
  game.step(1);
}

Deno.bench({
  name: "referenceDiorama: step(1)",
  group: "reference Levels",
  baseline: true,
  warmup: 60,
  fn() {
    diorama.step(1);
  },
});

Deno.bench({
  name: "referenceStorybook: step(1)",
  group: "reference Levels",
  warmup: 60,
  fn() {
    storybook.step(1);
  },
});

Deno.bench({
  name: "referenceDiorama: step(1) during 2 s Diorama ↔ Storybook transitions",
  group: "reference Levels",
  warmup: 60,
  fn() {
    stepWithTransition(transitioning);
  },
});
