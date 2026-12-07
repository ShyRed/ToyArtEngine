/**
 * Open World rings on the current Quality (AST-18; M18 contract §11): the client requests the
 * Level's Streaming Rings, never beyond the server's limits (M13) nor the `openWorldRings` of the
 * renderer's current Quality (`low`: render 2, low detail 4; else M13's 3 / 6). A Quality switch
 * takes effect at the next ring update: the streaming step calls {@link applyQualityRings} each
 * Frame, which costs a string comparison until the level changes.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { type QualityLevel, qualitySettings } from "@toyart/render";
import type { ChunkTransition, StreamingRingRadii } from "@toyart/world";
import type { GameLink } from "../game_link.ts";

/** The server's ring limits (`RoomJoined.openWorld`). */
export interface ServerRingLimits {
  readonly simulateRadius: number;
  readonly renderRadius: number;
  readonly lowDetailRadius: number;
}

/**
 * The renderer's current Quality, or null in Games without a renderer (headless) or without the
 * `gameLink` Resource. A plain loop like `linkedGame` (no allocation per Frame); not imported from
 * `game_link.ts` so this lazy chunk does not split that eager module out of its chunk (M18 §2.3).
 */
export function renderQualityOf(world: World): QualityLevel | null {
  const resources = world.registry.resources();
  for (let i = 0; i < resources.length; i++) {
    if (resources[i].name !== "gameLink") continue;
    const link = world.resource("gameLink" as never) as GameLink;
    const game = link.game as { readonly renderer?: { readonly quality: QualityLevel } } | null;
    return game?.renderer?.quality ?? null;
  }
  return null;
}

/** The rings to request: the Level's, clamped by the server and by the Quality (when known). */
export function clampStreamingRings(
  rings: StreamingRingRadii,
  server: ServerRingLimits,
  quality: QualityLevel | null,
): StreamingRingRadii {
  const limit = quality === null ? null : qualitySettings(quality).openWorldRings;
  const lowDetail = Math.min(rings.lowDetail, server.lowDetailRadius, limit?.lowDetail ?? Infinity);
  const render = Math.min(rings.render, server.renderRadius, lowDetail, limit?.render ?? Infinity);
  const simulate = Math.min(rings.simulate, server.simulateRadius, render);
  return Object.freeze({ simulate, render, lowDetail });
}

/** The parts of the Open World state the Quality rings update. */
export interface QualityRingsState {
  rings: StreamingRingRadii;
  /** The Quality the rings were clamped for (null: no renderer). */
  ringsQuality: QualityLevel | null;
}

/** The streamer's ring setter (optional on test doubles). */
export interface RingsSetter {
  setRings?(rings: StreamingRingRadii, out: ChunkTransition[]): number;
}

/**
 * Re-clamps the rings when the Quality changed since they were set and hands them to the streamer;
 * returns the transitions written into `out` (0 when nothing changed).
 */
export function applyQualityRings(
  world: World,
  state: QualityRingsState,
  levelRings: StreamingRingRadii,
  server: ServerRingLimits,
  streamer: RingsSetter,
  out: ChunkTransition[],
): number {
  const quality = renderQualityOf(world);
  if (quality === state.ringsQuality) return 0;
  state.ringsQuality = quality;
  const rings = clampStreamingRings(levelRings, server, quality);
  const old = state.rings;
  if (
    rings.simulate === old.simulate && rings.render === old.render &&
    rings.lowDetail === old.lowDetail
  ) return 0;
  if (streamer.setRings === undefined) return 0; // a test double without ring changes
  state.rings = rings;
  return streamer.setRings(rings, out);
}
