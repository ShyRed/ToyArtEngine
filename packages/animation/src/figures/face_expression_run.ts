/**
 * The body of System `animation.faceExpression` (M21 contract §15.4), loaded through `import()`
 * by `face_expression.ts` the first Tick a `toyFigureFace` exists (§2.3: Games without Toy
 * Figures never load it). The rules are in `face_expression.ts`'s module doc. Allocation-free per
 * Tick once every face has been seen.
 *
 * Internal module.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { StyleState } from "@toyart/style";
import { blinkUniform } from "../animator/blink.ts";
import {
  FACE_BLINK_CLOSED_S,
  FACE_BLINK_INTERVAL_S,
  FACE_HOLD_S,
  FACE_TALK_HZ,
  type FaceExpressionContext,
  TOY_FIGURE_FACE_EXPRESSIONS,
  type ToyFigureFaceExpression,
} from "./face_expression.ts";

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

/** One Tick of `animation.faceExpression` (see the module doc of `face_expression.ts`). */
export function runFaceExpressions(world: World, ctx: FaceExpressionContext): void {
  const events = ctx.events.read("animationEvent");
  const faces = ctx.queries.faces.entities;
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
}

/** Forgets an Entity's blink clock (it lost `toyFigureFace`). */
export function forgetFace(world: World, entity: EntityId): void {
  faceWorlds.get(world)?.clocks.delete(entity);
}
