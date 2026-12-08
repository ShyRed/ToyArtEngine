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
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineSystem,
  type EntityId,
  field,
  type Unsubscribe,
  type World,
} from "@toyart/core";
import type { StyleState } from "@toyart/style";
import { blinkUniform } from "../animator/blink.ts";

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
/** The clip whose rows mean "talking". */
const TALK_CLIP = "talk";
const REDUCE_MOTION_LAYER = "reduceMotion";

/** `face.<expression>` event names → expression (no string work per event). */
const EVENT_EXPRESSIONS: ReadonlyMap<string, ToyFigureFaceExpression> = new Map(
  TOY_FIGURE_FACE_EXPRESSIONS.map((expression) => [`face.${expression}`, expression]),
);

/** One face's blink schedule, in Ticks (-1 = none scheduled yet). */
class FaceClock {
  startTick = -1;
  endTick = -1;
}

/** Per World: the style read for reduced motion and every face's clock. */
class FaceWorld {
  readonly style: StyleState | null;
  styleVersion = -1;
  reducedMotion = false;
  readonly clocks = new Map<EntityId, FaceClock>();
  readonly draw = new Float64Array(1);

  constructor(style: StyleState | null) {
    this.style = style;
  }

  /** Reduced motion, read again only when the style changed (`layers()` allocates). */
  reduced(): boolean {
    const style = this.style;
    if (style === null || style.version === this.styleVersion) return this.reducedMotion;
    this.styleVersion = style.version;
    this.reducedMotion = style.layers().some((layer) =>
      layer.id === REDUCE_MOTION_LAYER && layer.weight > 0
    );
    return this.reducedMotion;
  }
}

const faceWorlds = new WeakMap<World, FaceWorld>();

function faceWorldOf(world: World): FaceWorld {
  let state = faceWorlds.get(world);
  if (state === undefined) {
    const hasStyle = world.registry.resources().some((resource) => resource.name === "style");
    state = new FaceWorld(hasStyle ? world.resource("style") : null);
    faceWorlds.set(world, state);
  }
  return state;
}

/**
 * Advances `clock` to `tick` and tells whether the eyes are closed. A blink starts a seeded 2–5 s
 * after the previous one ended and stays closed {@link FACE_BLINK_CLOSED_S}.
 */
function blinking(
  clock: FaceClock,
  seed: number,
  tick: number,
  tickRate: number,
  draw: Float64Array,
): boolean {
  if (clock.endTick < 0 || tick > clock.endTick) {
    const from = clock.endTick < 0 ? tick : clock.endTick;
    blinkUniform(seed, from, draw);
    const [min, max] = FACE_BLINK_INTERVAL_S;
    const interval = Math.max(1, Math.round((min + draw[0] * (max - min)) * tickRate));
    clock.startTick = from + interval;
    clock.endTick = clock.startTick + Math.max(1, Math.round(FACE_BLINK_CLOSED_S * tickRate)) - 1;
  }
  return tick >= clock.startTick && tick <= clock.endTick;
}

/** True while a `talk` clip row has weight on the Entity's pose. */
function talking(rows: readonly { clip: string; weight: number }[] | undefined): boolean {
  if (rows === undefined) return false;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].weight > 0 && rows[i].clip === TALK_CLIP) return true;
  }
  return false;
}

/** System `animation.faceExpression`. */
export const faceExpressionSystem = defineSystem({
  phase: "postTick",
  doc:
    "Switches Toy Figure Face Decals on face.* animation events, blinks them on a seed and flaps the mouth while talking.",
  labels: ["animation"],
  after: ["animation.animator"],
  reads: ["animationEvent"],
  queries: { faces: { with: ["toyFigureFace"] } },
  run(world, ctx) {
    const events = ctx.events.read("animationEvent");
    const faces = ctx.queries.faces.entities;
    if (faces.length === 0) return;
    const state = faceWorldOf(world);
    const dt = ctx.time.fixedDelta;
    const tick = ctx.time.tick;
    const tickRate = Math.round(1 / dt);
    const reduced = state.reduced();

    for (let i = 0; i < events.length; i++) {
      const expression = EVENT_EXPRESSIONS.get(events[i].name);
      if (expression === undefined) continue;
      const id = events[i].entity;
      const face = id === null ? undefined : world.get(id)?.toyFigureFace;
      if (face === undefined) continue;
      if (face.expression !== expression) face.expression = expression;
      // +dt: the hold is counted down below in this same Tick.
      face.holdS = FACE_HOLD_S[expression] > 0 ? FACE_HOLD_S[expression] + dt : 0;
    }

    for (let i = 0; i < faces.length; i++) {
      const entity = faces[i];
      const face = entity.toyFigureFace;
      let clock = state.clocks.get(entity.id);
      if (clock === undefined) {
        clock = new FaceClock();
        state.clocks.set(entity.id, clock);
      }
      const closed = blinking(clock, face.blinkSeed, tick, tickRate, state.draw);
      if (face.holdS > 0) {
        face.holdS = Math.max(0, face.holdS - dt);
        if (face.holdS > 0) continue;
      }
      let next: ToyFigureFaceExpression;
      if (talking(entity.animatorPose?.poses)) {
        next = reduced || Math.floor(tick * dt * FACE_TALK_HZ) % 2 === 0 ? "talkA" : "talkB";
      } else next = closed ? "blink" : "neutral";
      if (face.expression !== next) face.expression = next;
    }
  },
});

/** Forgets an Entity's blink clock when it loses `toyFigureFace` (the Plugin installs it). */
export function installFaceHooks(world: World): Unsubscribe {
  return world.query({ with: ["toyFigureFace"] }).onEntityRemoved((entity) => {
    faceWorlds.get(world)?.clocks.delete(entity.id);
  });
}
