/**
 * Systems (CORE-04): plain functions with a phase-typed context.
 *
 * @module
 */

import type { DebugDraw } from "../debug/debug_draw.ts";
import type { Query, QuerySpec } from "../ecs/query.ts";
import type { EventName } from "../../mod.ts";
import type { World } from "../ecs/world.ts";
import type { SystemEvents } from "../events/event_bus.ts";
import type { Logger } from "../log/logger.ts";
import type { FrameTime, TickTime } from "../loop/time.ts";
import type { SeededRandom } from "../random/seeded_random.ts";
import type { Phase, TickPhase } from "./phase.ts";

/** Declared queries of a System: local name -> spec. */
export type QuerySpecs = { readonly [name: string]: QuerySpec };
/** The resolved Query objects for declared {@link QuerySpecs}. */
export type QueriesOf<Q extends QuerySpecs> = {
  readonly [N in keyof Q]: Q[N] extends QuerySpec<infer W> ? Query<W> : never;
};

/** What a System gets besides the World. One object per System, created once and updated in place. */
export interface SystemContext<
  P extends Phase = Phase,
  Q extends QuerySpecs = QuerySpecs,
  R extends EventName = never,
> {
  /** Full System name, "hello.move". */
  readonly name: string;
  readonly phase: P;
  /** Phase-typed: TickTime in Tick phases (no alpha), FrameTime in frame phases. */
  readonly time: P extends TickPhase ? TickTime : FrameTime;
  /** Seconds to integrate: fixedDelta in Tick phases, scaled Frame delta in frame phases (0 while paused). Same as time.delta. */
  readonly dt: number;
  /** The declared queries, resolved once at schedule resolution. */
  readonly queries: QueriesOf<Q>;
  readonly events: SystemEvents<R>;
  /** Deterministic stream for this System: new SeededRandom(deriveSeed(world.seed, "system", name)). */
  readonly random: SeededRandom;
  /** Logger whose category is the Plugin name. */
  readonly log: Logger;
  /** Immediate-mode debug shapes (no-op when debug drawing is off). */
  readonly debug: DebugDraw;
}

/** A bare-function System: runs in `tick`, declares nothing. */
// deno-lint-ignore ban-types
export type SystemFunction = (world: World, ctx: SystemContext<"tick", {}, never>) => void;

/** A System with a phase, declared queries, declared event reads, ordering and labels. */
export interface SystemDefinition<
  P extends Phase = Phase,
  Q extends QuerySpecs = QuerySpecs,
  R extends EventName = never,
> {
  readonly kind: "system";
  /** Default "tick". */
  readonly phase: P;
  readonly doc?: string;
  readonly queries?: Q;
  /** Event types this System reads with ctx.events.read. */
  readonly reads?: readonly R[];
  /** Ordering references (same phase only), resolved as described below. */
  readonly after?: readonly string[];
  readonly before?: readonly string[];
  /** Ordering groups other Plugins can target ("physics", "netReceive"): camelCase, no dots. */
  readonly labels?: readonly string[];
  /** The System: a plain function. Must not allocate per call in hot paths. */
  run(world: World, ctx: SystemContext<P, Q, R>): void;
}

/** Identity helper that keeps the literal phase, query and event types for inference. */
export function defineSystem<
  const P extends Phase = "tick",
  // deno-lint-ignore ban-types
  const Q extends QuerySpecs = {},
  const R extends EventName = never,
>(
  definition: Omit<SystemDefinition<P, Q, R>, "kind" | "phase"> & { readonly phase?: P },
): SystemDefinition<P, Q, R> {
  return { ...definition, kind: "system", phase: definition.phase ?? ("tick" as P) };
}
