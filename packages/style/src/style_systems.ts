/**
 * The style Systems (M03 contract §4.9, schedule §11.1).
 *
 * - `style.evaluate` (postTick, after label `physicsWriteback`, before label `animation`; label
 *   `styleEvaluate`, because the contract's `style` collides with the System `render.style`):
 *   copies `vector` -> `previousVector`, computes Style Zone weights from the anchor, advances
 *   transitions and fades by one Tick, evaluates the stack and emits `styleTransitionFinished`.
 *   Allocation-free per Tick (U11).
 * - `style.debugDraw` (preRender, trailing label `phaseEnd` so it runs after the render
 *   Systems): draws Style Zones (dashed inner falloff shell) when `style.debugZones` is set.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import "./style_events.ts"; // registers the styleTransitionFinished payload type emitted here
import type { StyleStateInternal } from "./style_state.ts";
import { drawStyleZone } from "./zones/zone_debug_draw.ts";

/** System `style.evaluate`. */
export const styleEvaluateSystem = defineSystem({
  phase: "postTick",
  doc: "Evaluates the style stack for this Tick: transitions, layer fades, Style Zones.",
  labels: ["styleEvaluate"],
  after: ["physicsWriteback"],
  before: ["animation"],
  queries: {
    zones: { with: ["styleZone", "transform"] },
    anchors: { with: ["styleAnchor", "transform"] },
  },
  run(world, ctx) {
    const state = world.resource("style") as StyleStateInternal;
    const finished = state.evaluate(
      ctx.time,
      ctx.queries.zones.entities,
      ctx.queries.anchors.entities,
    );
    for (let i = 0; i < finished.length; i++) {
      const finish = finished[i];
      ctx.events.emit("styleTransitionFinished", {
        id: finish.id,
        kind: finish.kind,
        layer: finish.layer,
      });
    }
  },
});

/** Debug color of Style Zones. */
export const ZONE_DEBUG_COLOR = "#B49CF0";

/** System `style.debugDraw`. */
export const styleDebugDrawSystem = defineSystem({
  phase: "preRender",
  doc:
    "Draws Style Zones (box or sphere, dashed inner falloff shell) when style.debugZones is set.",
  // Trailing label: after every render preRender System (render may be absent, so no direct reference).
  labels: ["phaseEnd"],
  queries: { zones: { with: ["styleZone", "transform"] } },
  run(world, ctx) {
    if (!world.resource("style").debugZones) return;
    const zones = ctx.queries.zones.entities;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      drawStyleZone(ctx.debug, zone.styleZone, zone.transform.position, ZONE_DEBUG_COLOR);
    }
  },
});
