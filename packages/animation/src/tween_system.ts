/**
 * `animation.tweens` (postTick, label `animation`, after `physicsWriteback`, before
 * `core.hierarchy`): advances every tween by `fixedDelta` per Tick (§6 of the M01 contract).
 *
 * Timeline of one tween, in seconds since it was added (`elapsed`):
 *
 * ```text
 * |-- delay --|-- play 0 --|-- play 1 --| ... |-- play repeat --|  -> finished
 *             ^ start: capture `from` ("current") and `to` ("relative")
 * ```
 *
 * Every play lasts `duration`; with `yoyo`, odd plays run backwards (to -> from). `repeat: -1`
 * plays forever and never finishes.
 *
 * @module
 */

import {
  defineSystem,
  type Entity,
  isToyArtError,
  type Logger,
  type SystemContext,
  type World,
} from "@toyart/core";
import { animationErrors } from "./animation_errors.ts";
import { curveIO, easeCurveIO } from "./easing.ts";
import {
  type CompiledPath,
  compiledPathFor,
  hasPathTarget,
  holderOf,
  lastKey,
  pathCacheOf,
  readPath,
  writePath,
} from "./numeric_path.ts";
import type { TweenData } from "./tweens_component.ts";
import "./tween_finished_event.ts"; // registers the tweenFinished payload type this file emits

/**
 * Seconds of float error absorbed when comparing sums of `fixedDelta` (60 * 1/60 may be
 * 0.9999999999999999). The same tolerance the Simulation's accumulator uses.
 */
const EPS = 1e-9;

/** The tween System; animationPlugin registers it under the key `tweens`. */
export const tweenSystem = defineSystem({
  phase: "postTick",
  doc: "Advances every running tween by one Tick and writes the eased values.",
  labels: ["animation"],
  after: ["physicsWriteback"],
  before: ["core.hierarchy"],
  queries: { tweening: { with: ["tweens"] } },
  run(world, ctx) {
    const entities = ctx.queries.tweening.entities;
    if (entities.length === 0) return;
    const cache = pathCacheOf(world);
    for (let e = 0; e < entities.length; e++) {
      const entity = entities[e];
      const list = entity.tweens.list;
      // Advance in list order (a later tween on the same path wins) and compact in place.
      let kept = 0;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const compiled = cache.get(item.path) ?? compileOrReport(world, ctx.log, item.path);
        const keep = compiled !== undefined && advanceTween(world, ctx, entity, item, compiled);
        if (keep) list[kept++] = item;
      }
      if (kept !== list.length) list.length = kept;
    }
  },
});

/** What advanceTween uses of the System's context. */
type TweenContext = Pick<SystemContext<"postTick">, "time" | "events" | "log">;

/**
 * Advance one tween by `fixedDelta` and write its value. Returns false when the tween is done
 * (finished, or its target Component is gone) and must leave the list. Allocation-free unless it
 * finishes: no double is passed to or returned from a call (V8 would box it when not inlining),
 * which is why `dt` comes from `ctx` and the ease goes through `curveIO`.
 */
function advanceTween(
  world: World,
  ctx: TweenContext,
  entity: Entity,
  item: TweenData,
  compiled: CompiledPath,
): boolean {
  const { events, log } = ctx;
  if (!hasPathTarget(compiled, entity)) {
    warnOnce(
      world,
      log,
      item.path,
      () => animationErrors.tweenTargetMissing({ entity: entity.id, path: item.path }),
    );
    return false;
  }

  item.elapsed += ctx.time.fixedDelta;
  if (item.elapsed + EPS < item.delay) return true;

  if (!item.started) {
    if (item.start === "current") item.from = readPath(compiled, entity);
    if (item.target === "relative") item.to = item.from + item.to;
    item.started = true;
  }

  const active = item.elapsed - item.delay;
  const duration = item.duration;
  const forever = item.repeat === -1;

  if (!forever && (duration === 0 || active + EPS >= duration * (item.repeat + 1))) {
    // The last play runs backwards when yoyo flips an odd number of times.
    const endsAtFrom = item.yoyo && item.repeat % 2 === 1;
    writePath(compiled, entity, endsAtFrom ? item.from : item.to);
    events.emit("tweenFinished", {
      entity: entity.id,
      id: item.id,
      path: item.path,
      tag: item.tag,
    });
    return false;
  }

  let play = 0;
  let t = 1;
  if (duration > 0) {
    play = Math.floor((active + EPS) / duration);
    t = Math.min(Math.max((active - play * duration) / duration, 0), 1);
  }
  curveIO[0] = t;
  easeCurveIO(item.ease);
  const k = curveIO[1];
  // Both ends are read on every call and the direction only picks between locals, so V8 has type
  // feedback for every operation long before the first backwards play (no late deoptimization).
  const from = item.from;
  const to = item.to;
  const backwards = item.yoyo && play % 2 === 1;
  const start = backwards ? to : from;
  const end = backwards ? from : to;
  const value = start + (end - start) * k;
  const holder = holderOf(compiled, entity)!;
  // Named stores for vector components: V8 boxes a double written through a keyed store that has
  // seen more than one (shape, key) pair, so only the remaining number fields use `holder[key]`.
  // That store stays allocation-free while a Game tweens one such field shape (say mover.speed);
  // with several it allocates one heap number per write.
  const key = lastKey(compiled);
  switch (key) {
    case "x":
      holder.x = value;
      break;
    case "y":
      holder.y = value;
      break;
    case "z":
      holder.z = value;
      break;
    default:
      holder[key] = value;
  }
  return true;
}

/**
 * Compile a path the cache does not know yet. tween() always compiles first, so this only runs for
 * tween data written another way (automation `set`, loaded data). An invalid path logs its TAE5001
 * error once per World and path, and the tween is dropped (undefined).
 */
function compileOrReport(world: World, log: Logger, path: string): CompiledPath | undefined {
  try {
    return compiledPathFor(world, path);
  } catch (error) {
    warnOnce(world, log, `invalid:${path}`, () => error as Error, "error");
    return undefined;
  }
}

/** Keys already reported per World ("once per path"). Created lazily on the first report. */
const reported = new WeakMap<World, Set<string>>();

/** Log the error `error()` builds unless `key` was already reported in this World. */
function warnOnce(
  world: World,
  log: Logger,
  key: string,
  error: () => Error,
  level: "warn" | "error" = "warn",
): void {
  let keys = reported.get(world);
  if (keys === undefined) {
    keys = new Set();
    reported.set(world, keys);
  }
  if (keys.has(key)) return;
  keys.add(key);
  const value = error();
  const message = isToyArtError(value) ? value : value.message;
  if (level === "error") log.error(message);
  else log.warn(message);
}
