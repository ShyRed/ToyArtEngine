/**
 * Where Target Assist finds Assist Targets (INP-16; M18 contract §12.6): every Entity with
 * `assistTarget` and `transform`, plus implicit sources other Plugins add. The Gameplay Kit adds its
 * platformer enemies and hostile NPCs (`patrol`, `stompable`, `contactDamage`) this way, so they are
 * Assist Targets of weight 1 by default without a Component written at runtime (which would be
 * replicated); an explicit `assistTarget` overrides the default, and weight 0 opts an Entity out.
 *
 * Internal module.
 *
 * @module
 */

import type { ComponentName, EntityWith, Query, World } from "@toyart/core";

/** One live query of candidates: explicit ones read `assistTarget.weight`, implicit ones weigh 1. */
export interface AssistTargetSource {
  readonly query: Query<"transform">;
  readonly explicit: boolean;
}

const sources = new WeakMap<World, AssistTargetSource[]>();

/** The sources of `world` (the `assistTarget` query first; created on first use). */
export function assistTargetSources(world: World): readonly AssistTargetSource[] {
  let list = sources.get(world);
  if (list === undefined) {
    list = [{ query: world.query({ with: ["assistTarget", "transform"] }), explicit: true }];
    sources.set(world, list);
  }
  return list;
}

/**
 * Adds an implicit source: Entities with `component` and `transform` but no `assistTarget` are
 * Assist Targets of weight 1. Idempotent per component.
 */
export function addImplicitAssistTargets(world: World, component: ComponentName): void {
  const list = assistTargetSources(world) as AssistTargetSource[];
  const query = world.query({ with: [component, "transform"], without: ["assistTarget"] });
  if (list.some((source) => source.query === query)) return;
  list.push({ query: query as unknown as Query<"transform">, explicit: false });
}

/** The weight of a candidate of `source` (explicit: its `assistTarget.weight`; implicit: 1). */
export function weightOf(source: AssistTargetSource, entity: EntityWith<"transform">): number {
  if (!source.explicit) return 1;
  return (entity as EntityWith<"transform" | "assistTarget">).assistTarget.weight;
}
