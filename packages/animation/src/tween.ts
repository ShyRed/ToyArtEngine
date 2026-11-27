/**
 * Starting and cancelling tweens (ANI-01).
 *
 * A tween is plain data appended to the Entity's `tweens` Component; the `animation.tweens` System
 * advances it (see tween_system.ts). Nothing here keeps state outside the World.
 *
 * @module
 */

import { type Entity, isToyArtError, type ValidationProblem, type World } from "@toyart/core";
import { animationErrors } from "./animation_errors.ts";
import { type EaseName, isEaseName } from "./easing.ts";
import { compiledPathFor, type NumericPath } from "./numeric_path.ts";
import type { TweenData } from "./tweens_component.ts";

/** Exactly one of `to` (absolute) or `by` (relative to the start value). */
export type TweenTarget = { readonly to: number; readonly by?: never } | {
  readonly by: number;
  readonly to?: never;
};
/** Options of {@link tween}. */
export type TweenOptions = TweenTarget & {
  /** Start value; default: the field's value when the tween starts. */
  readonly from?: number;
  /** Seconds, >= 0. */
  readonly duration: number;
  /** Seconds before starting (first play only). Default 0. */
  readonly delay?: number;
  /** Default "easeInOutSine". */
  readonly ease?: EaseName;
  /** Extra plays; -1 = forever. Default 0. */
  readonly repeat?: number;
  /** Default false. */
  readonly yoyo?: boolean;
  /** Label for cancelTweens and the tweenFinished event. Default "". */
  readonly tag?: string;
};

/** The `tweens.list` capacity (its schema's `maxLength`). */
const MAX_TWEENS_PER_ENTITY = 32;
/** The `tag` field's `maxLength`. */
const MAX_TAG_LENGTH = 32;

/** One step of {@link tweenSequence}. */
type SequenceStep = { readonly path: NumericPath } & TweenOptions;

/**
 * Tween one numeric Component field. Returns the tween id (unique per Entity).
 * The path is compiled and checked against the registry at once (TAE5001): it must end in a
 * `number` field or a component of a `vec2`/`vec3` field; `integer`, `tick`, `quat` and list paths
 * are rejected. Bad options throw TAE5003.
 * The tween is appended to `world.ensure(entity, "tweens").list`, so several tween() calls on an
 * Entity without `tweens` in one phase all survive the flush. It advances from the next
 * animation.tweens run that sees it.
 *
 * Several tweens on one Entity run in parallel. Two on the same path both write it; the one added
 * later wins each Tick. To restart an effect, cancel the running one first
 * (`cancelTweens(world, entity, { tag })`) and pass `from`, or the new tween starts from the
 * in-between value.
 */
export function tween(
  world: World,
  entity: Entity,
  path: NumericPath,
  options: TweenOptions,
): number {
  const data = buildTween(world, path, options, 0);
  return appendTweens(world, entity, [data])[0];
}

/**
 * Tweens one after another (delays computed). Returns their ids.
 *
 * Step `i` starts when step `i - 1` has finished all its plays (its own `delay` is added on top).
 * Steps without `from` capture the field's value when they start, so consecutive steps on one path
 * continue from where the previous step ended. Only the last step may use `repeat: -1` (TAE5003
 * otherwise). Every step is checked before any is appended, so a bad step appends nothing.
 */
export function tweenSequence(
  world: World,
  entity: Entity,
  steps: readonly ({ readonly path: NumericPath } & TweenOptions)[],
): number[] {
  if (steps.length === 0) return [];
  const tweens: TweenData[] = [];
  let startsAt = 0;
  steps.forEach((step: SequenceStep, index) => {
    const data = buildTween(world, step.path, step, startsAt);
    if (data.repeat === -1 && index < steps.length - 1) {
      throw animationErrors.invalidTweenOptions({
        path: step.path,
        reason:
          `sequence step ${index} repeats forever (repeat: -1), so the steps after it would never start; only the last step may repeat forever`,
      });
    }
    startsAt = data.delay + data.duration * (data.repeat + 1);
    tweens.push(data);
  });
  return appendTweens(world, entity, tweens);
}

/** Stop tweens: all, or those matching `tag` / `id`. Values stay where they are; no event is emitted. */
export function cancelTweens(
  world: World,
  entity: Entity,
  filter?: { readonly tag?: string; readonly id?: number },
): void {
  const tweens = tweensToCancel(world, entity);
  if (tweens === undefined) return;
  const list = tweens.list;
  let kept = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const matches = (filter?.tag === undefined || item.tag === filter.tag) &&
      (filter?.id === undefined || item.id === filter.id);
    if (!matches) list[kept++] = item;
  }
  list.length = kept;
}

/**
 * The `tweens` data cancelTweens works on. Inside a phase, a `tweens` Component that tween() queued
 * earlier in the same phase (also on an Entity spawned in this phase) is only reachable through
 * `ensure`, so it is used there for live and pending Entities (at worst it attaches an empty list,
 * which tween() would have attached anyway). A despawned Entity keeps its own data.
 */
function tweensToCancel(world: World, entity: Entity): Entity["tweens"] {
  if (world.has(entity, "tweens") || !world.isDeferring) return entity.tweens;
  try {
    return world.ensure(entity, "tweens");
  } catch (error) {
    if (isToyArtError(error, "TAE1002")) return entity.tweens; // despawned: nothing queued for it
    throw error;
  }
}

/** Append checked tweens to the Entity's list, assigning ids. Returns the ids. */
function appendTweens(world: World, entity: Entity, items: TweenData[]): number[] {
  const tweens = world.ensure(entity, "tweens");
  if (tweens.list.length + items.length > MAX_TWEENS_PER_ENTITY) {
    throw animationErrors.invalidTweenOptions({
      path: items[0]?.path ?? "",
      reason:
        `Entity ${entity.id} already runs ${tweens.list.length} tweens; ${items.length} more would exceed the limit of ${MAX_TWEENS_PER_ENTITY} (cancel some with cancelTweens first)`,
    });
  }
  return items.map((item) => {
    item.id = tweens.nextId;
    tweens.nextId += 1;
    tweens.list.push(item);
    return item.id;
  });
}

/**
 * Check the path (TAE5001) and the options (TAE5003, every problem at once) and build the tween's
 * data. `delayOffset` shifts the start (sequences). The id is assigned when it is appended.
 *
 * The object is built from `{}` one property at a time instead of with an object literal. V8 gives
 * literals with the same keys in the same order one shared hidden-class tree, and the `tweens`
 * schema's own `field.object({ id, path, ... })` literal has exactly these keys holding descriptor
 * objects. A tween literal would inherit that tree, its number fields would be stored as generic
 * values, and every fractional write by animation.tweens would allocate a heap number (PERF-05).
 */
function buildTween(
  world: World,
  path: string,
  options: TweenOptions,
  delayOffset: number,
): TweenData {
  compiledPathFor(world, path);

  const problems: ValidationProblem[] = [];
  const problem = (field: string, message: string, expected: string, received: unknown) =>
    problems.push({ path: field, message, expected, received: describe(received) });
  const isFiniteNumber = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

  const { to, by, from, duration, delay = 0, ease = "easeInOutSine" } = options;
  const { repeat = 0, yoyo = false, tag = "" } = options;
  if ((to === undefined) === (by === undefined)) {
    problems.push({
      path: "to/by",
      message: to === undefined
        ? "give exactly one of `to` (absolute) or `by` (relative); neither is set"
        : "give exactly one of `to` (absolute) or `by` (relative); both are set",
    });
  }
  if (to !== undefined && !isFiniteNumber(to)) problem("to", "must be finite", "number", to);
  if (by !== undefined && !isFiniteNumber(by)) problem("by", "must be finite", "number", by);
  if (from !== undefined && !isFiniteNumber(from)) {
    problem("from", "must be finite", "number", from);
  }
  if (!isFiniteNumber(duration) || duration < 0) {
    problem("duration", "must be a finite number of seconds >= 0", "number >= 0", duration);
  }
  if (!isFiniteNumber(delay) || delay < 0) {
    problem("delay", "must be a finite number of seconds >= 0", "number >= 0", delay);
  }
  if (!Number.isSafeInteger(repeat) || repeat < -1) {
    problem("repeat", "must be an integer >= -1 (-1 = forever)", "integer >= -1", repeat);
  }
  if (!isEaseName(ease)) problem("ease", "is not a known easing curve", "an EaseName", ease);
  if (typeof yoyo !== "boolean") problem("yoyo", "must be a boolean", "boolean", yoyo);
  if (typeof tag !== "string" || tag.length > MAX_TAG_LENGTH) {
    problem("tag", `must be a string of at most ${MAX_TAG_LENGTH} characters`, "string", tag);
  }
  if (problems.length > 0) {
    const reason = problems.length === 1
      ? `${problems[0].path} ${problems[0].message}`
      : `${problems.length} problems in the options`;
    throw animationErrors.invalidTweenOptions({ path, reason }, problems);
  }

  // Built property by property on purpose: see newTweenData.
  const data = {} as Record<keyof TweenData, unknown>;
  data.id = 0;
  data.path = path;
  data.start = from === undefined ? "current" : "given";
  data.from = from ?? 0;
  data.target = by === undefined ? "absolute" : "relative";
  data.to = by ?? to;
  data.duration = duration;
  data.delay = delayOffset + delay;
  data.ease = ease;
  data.repeat = repeat;
  data.yoyo = yoyo;
  data.elapsed = 0;
  data.started = false;
  data.tag = tag;
  return data as TweenData;
}

/** A short printable form of a received value for validation problems. */
function describe(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}
