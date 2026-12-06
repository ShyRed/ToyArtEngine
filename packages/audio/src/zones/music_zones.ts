/**
 * Music Zones (M15 contract §10): each Frame, after the Listener pose, the `musicZone` that holds
 * the Listener with the highest priority (then the lowest Entity id) is the current zone; the
 * current zone keeps holding the Listener until it is {@link MUSIC_ZONE_HYSTERESIS_M} outside.
 * When the current zone changes to a zone, that zone's music plays and its intensity applies;
 * when the Listener leaves every zone, the music the Game requested last resumes. Between changes
 * the zones do nothing, so API calls made inside a zone hold ("last change wins").
 *
 * Steady state allocates nothing, and with no `musicZone` in the World nothing is evaluated.
 *
 * @module
 */

import type { ComponentData, Entity, Logger, Query, Vec3, World } from "@toyart/core";
import { MUSIC_ZONE_HYSTERESIS_M } from "../audio_constants.ts";
import type { SoundRef } from "../audio_types.ts";
import type { MusicZone } from "../components/music_zone.ts";
import type { MusicZoneTarget } from "../runtime/runtime_types.ts";
import type { TransformData } from "../sources/component_reads.ts";
import { writeZoneDepth } from "./zone_eval.ts";
import { logCaught } from "../log_caught.ts";

/** `musicZone` fields. */
export type MusicZoneData = ComponentData<typeof MusicZone>;

/** Chooses the current Music Zone for the Listener and drives a {@link MusicZoneTarget}. */
export class MusicZones {
  readonly #target: MusicZoneTarget;
  readonly #log: Logger;
  #world: World | null = null;
  #query: Query<"musicZone" | "transform"> | null = null;
  #current: Entity | null = null;
  /** Depth of the Listener in the zone being tested, m (typed, so no double is boxed). */
  readonly #depth = new Float64Array(1);
  /** The shape handed to `writeZoneDepth` (Music Zones have no falloff). */
  readonly #volume: { shape: "box" | "sphere"; size: Readonly<Vec3>; falloff: number } = {
    shape: "box",
    size: { x: 0, y: 0, z: 0 },
    falloff: 0,
  };

  /** Drives `target`; failures of its calls are logged to `log`. */
  constructor(target: MusicZoneTarget, log: Logger) {
    this.#target = target;
    this.#log = log;
  }

  /** The current zone's Entity, or null outside every zone. */
  get current(): Entity | null {
    return this.#current;
  }

  /** Evaluates the zones for a Listener at `listener` (once per Frame). */
  update(world: World, listener: Readonly<Vec3>): void {
    const query = this.#queryOf(world);
    const count = query.size;
    if (count === 0 && this.#current === null) return;
    const entities = query.entities;
    let best: Entity | null = null;
    let bestPriority = 0;
    for (let i = 0; i < count; i++) {
      const entity = entities[i];
      const zone = entity.musicZone!;
      if (!this.#holds(entity, zone, entity.transform!, listener)) continue;
      if (
        best === null || zone.priority > bestPriority ||
        (zone.priority === bestPriority && entity.id < best.id)
      ) {
        best = entity;
        bestPriority = zone.priority;
      }
    }
    if (best === this.#current) return;
    this.#current = best;
    if (best === null) this.#call(() => this.#target.resumeGameMusic());
    else this.#enter(best.musicZone!);
  }

  /** Forgets the current zone (the runtime stops; nothing is called). */
  dispose(): void {
    this.#current = null;
    this.#query = null;
    this.#world = null;
  }

  /** True when the Listener is inside the zone (or within the hysteresis of the current one). */
  #holds(
    entity: Entity,
    zone: MusicZoneData,
    transform: TransformData,
    listener: Readonly<Vec3>,
  ): boolean {
    const volume = this.#volume;
    volume.shape = zone.shape;
    volume.size = zone.size;
    writeZoneDepth(this.#depth, 0, volume, transform.position, transform.rotation, listener);
    return entity === this.#current
      ? this.#depth[0] > -MUSIC_ZONE_HYSTERESIS_M
      : this.#depth[0] > 0;
  }

  /** Plays the zone's music and applies its intensity. */
  #enter(zone: MusicZoneData): void {
    const target = this.#target;
    const music = zone.music;
    this.#call(() => {
      switch (zone.kind) {
        case "style":
          target.playStyle(music.length > 0 ? music : undefined, {
            ...(zone.area.length > 0 ? { area: zone.area } : {}),
            worldSeed: 0,
          });
          break;
        case "midi":
          target.playMidi(music);
          break;
        case "track":
          target.play(music as SoundRef);
          break;
        case "score":
          target.playScore(music);
          break;
        case "silence":
          target.stop();
          break;
      }
    });
    if (zone.intensity >= 0) this.#call(() => target.intensity = zone.intensity);
  }

  /** Runs a target call; a throw is logged so one bad zone never stops the Frame. */
  #call(action: () => void): void {
    try {
      action();
    } catch (error) {
      logCaught(this.#log, error);
    }
  }

  #queryOf(world: World): Query<"musicZone" | "transform"> {
    if (world !== this.#world || this.#query === null) {
      this.#world = world;
      this.#current = null;
      this.#query = world.query({ with: ["musicZone", "transform"] });
    }
    return this.#query;
  }
}
