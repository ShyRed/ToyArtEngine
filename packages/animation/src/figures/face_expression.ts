/**
 * Visual Component `toyFigureFace` and System `animation.faceExpression` (M21 contract §15.4): the
 * current expression of a Toy Figure's Face Decal, read by render as a uniform cell index.
 *
 * Each Tick, for every Entity with `toyFigureFace`:
 *
 * 1. an `animationEvent` named `face.<expression>` on the Entity shows that expression and holds
 *    it ({@link FACE_HOLD_S}: `face.happy` 1.2 s TUNED; `face.neutral` ends a hold);
 * 2. while a hold runs, nothing else changes;
 * 3. otherwise, while a `talk` clip row has weight on its `animatorPose`, the mouth alternates
 *    `talkA`/`talkB` at 8 Hz (a static `talkA` under reduced motion);
 * 4. otherwise a seeded blink (every 2–5 s from `blinkSeed`, 0.12 s closed) shows `blink`, and
 *    `neutral` in between. Reduced motion keeps blinks.
 *
 * Animation imports only core, style and assets, so the expression list repeats procgen's
 * `FACE_EXPRESSIONS` in the same order; `packages/engine/src/figures/figure_lists_test.ts` keeps
 * them equal. Allocation-free per Tick once every face has been seen.
 *
 * Since M21 §2.3 the System's body (`face_expression_run.ts`) loads through `import()` the first
 * Tick a face exists, so Games without Toy Figures never ship it eagerly; faces stay as they are
 * until it arrived (a Tick or two). {@link loadFaceExpressionSystem} loads it ahead (tests, the
 * Toy Figure glue).
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineSystem,
  field,
  getLogger,
  type SystemContext,
  type Unsubscribe,
  type World,
} from "@toyart/core";
import type * as FaceExpressionRun from "./face_expression_run.ts";

/** The face expressions, in atlas cell order (procgen's `FACE_EXPRESSIONS`). */
export const TOY_FIGURE_FACE_EXPRESSIONS = Object.freeze(
  ["neutral", "blink", "happy", "hurt", "surprised", "talkA", "talkB"] as const,
);

/** One face expression. */
export type ToyFigureFaceExpression = typeof TOY_FIGURE_FACE_EXPRESSIONS[number];

/** Current expression of a Toy Figure's face. */
export const ToyFigureFace = defineComponent("toyFigureFace", {
  doc: "Current expression of a Toy Figure's Face Decal (ANI-16).",
  visual: true,
  fields: {
    expression: field.enum([...TOY_FIGURE_FACE_EXPRESSIONS], {
      default: "neutral",
      doc: "The shown face expression.",
    }),
    holdS: field.number({
      default: 0,
      min: 0,
      unit: "s",
      runtime: true,
      doc: "State: seconds the current expression still holds.",
    }),
    blinkSeed: field.integer({ default: 0, min: 0, doc: "Seed of the 2–5 s blink rhythm." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    toyFigureFace: ComponentData<typeof ToyFigureFace>;
  }
}

/** How long a `face.<expression>` event holds its expression, in seconds (TUNED). */
export const FACE_HOLD_S: Readonly<Record<ToyFigureFaceExpression, number>> = Object.freeze({
  neutral: 0,
  blink: 0.12,
  happy: 1.2,
  hurt: 0.6,
  surprised: 0.8,
  talkA: 0.25,
  talkB: 0.25,
});

/** Seconds between blinks (uniform) and seconds closed. */
export const FACE_BLINK_INTERVAL_S: readonly [number, number] = Object.freeze([2, 5]);
export const FACE_BLINK_CLOSED_S = 0.12;
/** Mouth flaps per second while talking. */
export const FACE_TALK_HZ = 8;
/** What the System's body reads (its queries, events and time). */
export type FaceExpressionContext = SystemContext<
  "postTick",
  { faces: { with: ["toyFigureFace"] } },
  "animationEvent"
>;

const log = getLogger("animation");

let runFaces: typeof FaceExpressionRun | null = null;
let loading: Promise<void> | null = null;

/** Loads the body of `animation.faceExpression` (once); the System runs it from then on. */
export function loadFaceExpressionSystem(): Promise<void> {
  loading ??= import("./face_expression_run.ts").then((code) => {
    runFaces = code;
  }, (error: unknown) => {
    loading = null;
    log.warn(`The Face Decal code did not load: ${String(error)}`);
  });
  return loading;
}

/** System `animation.faceExpression` (its body loads with the first face, see the module doc). */
export const faceExpressionSystem = defineSystem({
  phase: "postTick",
  doc:
    "Switches Toy Figure Face Decals on face.* animation events, blinks them on a seed and flaps the mouth while talking.",
  labels: ["animation"],
  after: ["animation.animator"],
  reads: ["animationEvent"],
  queries: { faces: { with: ["toyFigureFace"] } },
  run(world, ctx) {
    if (ctx.queries.faces.entities.length === 0) return;
    if (runFaces === null) {
      void loadFaceExpressionSystem();
      return;
    }
    runFaces.runFaceExpressions(world, ctx);
  },
});

/** Forgets an Entity's blink clock when it loses `toyFigureFace` (the Plugin installs it). */
export function installFaceHooks(world: World): Unsubscribe {
  return world.query({ with: ["toyFigureFace"] }).onEntityRemoved((entity) => {
    runFaces?.forgetFace(world, entity.id);
  });
}
