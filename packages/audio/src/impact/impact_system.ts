/**
 * Physics-driven sound (AUD-12, M14 contract §12): turns a Tick's `contactImpact` events into
 * impact sounds. The engine glue runs the System shell in `postTick` and passes the events with
 * an {@link ImpactBodyInfo}; audio names no physics or render Component.
 *
 * Call {@link ImpactSounds.handle} every `postTick`, also with no events: a pair counts as a new
 * contact when it had no event in the previous Tick. Allocation-free in steady state except the
 * plays themselves.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import type {
  AudioRuntimeCore,
  ContactImpactEvent,
  ImpactBodyInfo,
} from "../runtime/runtime_types.ts";
import { type ImpactSoundData, readComponent } from "../sources/component_reads.ts";
import {
  chooseSounding,
  IMPACT_PRIORITY,
  IMPACT_SOUNDS_PER_TICK,
  ImpactPairTable,
  impactPitch,
  impactStrength,
  impactVolumeDb,
  SOUNDING_A,
  SOUNDING_NONE,
  surfaceOf,
} from "./impact_mapping.ts";
import { SURFACE_SOFTNESS, SURFACE_SOUNDS } from "./surfaces.ts";

/** Cooldown entries kept before the table is cleared (bounds memory over long sessions). */
const MAX_COOLDOWN_ENTRIES = 4096;

/** Plays impact sounds from contact events. */
export class ImpactSounds {
  readonly #core: AudioRuntimeCore;
  readonly #pairs = new ImpactPairTable();
  /** Entity id → audio time of its last impact sound, s. */
  readonly #lastSoundS = new Map<number, number>();
  #tick = 0;
  #candidateEvent = new Int32Array(64);
  #candidateSide = new Int8Array(64);
  #candidateForce = new Float64Array(64);

  /** Plays through `core.playRef`. */
  constructor(core: AudioRuntimeCore) {
    this.#core = core;
  }

  /** Handles one Tick's events (call every `postTick`). */
  handle(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void {
    const tick = ++this.#tick;
    if (events.length > this.#candidateEvent.length) this.#grow(events.length);
    // Read the audio clock only when a contact rises (a clock read can box a double).
    let now = NaN;
    let candidates = 0;
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      const side = this.#soundingSide(world, event, bodies);
      if (side === SOUNDING_NONE) continue;
      const entity = side === SOUNDING_A ? event.a : event.b;
      const sound = readComponent<ImpactSoundData>(entity, "impactSound")!;
      const rising = this.#pairs.observe(
        event.a.id,
        event.b.id,
        tick,
        event.force >= sound.minForce,
      );
      if (!rising) continue;
      if (Number.isNaN(now)) now = this.#core.now();
      if (this.#coolingDown(entity, sound, now)) continue;
      this.#candidateEvent[candidates] = i;
      this.#candidateSide[candidates] = side;
      this.#candidateForce[candidates] = event.force;
      candidates++;
    }
    let played = 0;
    while (played < IMPACT_SOUNDS_PER_TICK) {
      const best = this.#strongest(candidates);
      if (best < 0) break;
      this.#candidateForce[best] = -1;
      const event = events[this.#candidateEvent[best]];
      const entity = this.#candidateSide[best] === SOUNDING_A ? event.a : event.b;
      const sound = readComponent<ImpactSoundData>(entity, "impactSound")!;
      // Two contacts of one Entity in one Tick: the cooldown of the first play holds the second.
      if (this.#coolingDown(entity, sound, now)) continue;
      this.#play(entity, sound, event.force, bodies, now);
      played++;
    }
  }

  #soundingSide(world: World, event: ContactImpactEvent, bodies: ImpactBodyInfo): number {
    const a = world.isAlive(event.a)
      ? readComponent<ImpactSoundData>(event.a, "impactSound")
      : undefined;
    const b = world.isAlive(event.b)
      ? readComponent<ImpactSoundData>(event.b, "impactSound")
      : undefined;
    if (a === undefined || b === undefined) {
      return chooseSounding(a !== undefined, false, 0, b !== undefined, false, 0);
    }
    return chooseSounding(
      true,
      bodies.isDynamic(event.a),
      SURFACE_SOFTNESS[surfaceOf(a.surface, bodies.familyOf(event.a))],
      true,
      bodies.isDynamic(event.b),
      SURFACE_SOFTNESS[surfaceOf(b.surface, bodies.familyOf(event.b))],
    );
  }

  #coolingDown(entity: Entity, sound: ImpactSoundData, now: number): boolean {
    const last = this.#lastSoundS.get(entity.id);
    return last !== undefined && now - last < sound.cooldownMs / 1000;
  }

  #strongest(candidates: number): number {
    let best = -1;
    for (let i = 0; i < candidates; i++) {
      const force = this.#candidateForce[i];
      if (force >= 0 && (best < 0 || force > this.#candidateForce[best])) best = i;
    }
    return best;
  }

  #play(
    entity: Entity,
    sound: ImpactSoundData,
    force: number,
    bodies: ImpactBodyInfo,
    now: number,
  ): void {
    const strength = impactStrength(force, sound.minForce, sound.maxForce);
    const surface = SURFACE_SOUNDS[surfaceOf(sound.surface, bodies.familyOf(entity))];
    const override = sound.sound.length > 0;
    if (this.#lastSoundS.size >= MAX_COOLDOWN_ENTRIES) this.#lastSoundS.clear();
    this.#lastSoundS.set(entity.id, now);
    this.#core.playRef(override ? sound.sound : surface.sound, {
      volumeDb: impactVolumeDb(strength, sound.volumeDb),
      playbackRate: impactPitch(strength),
      priority: IMPACT_PRIORITY,
      spatial: { entity, position: null, refDistance: 2, maxDistance: 30, rolloff: 1 },
      ...(override || surface.variation === undefined ? {} : { variation: surface.variation }),
    });
  }

  #grow(count: number): void {
    const size = Math.max(count, this.#candidateEvent.length * 2);
    this.#candidateEvent = new Int32Array(size);
    this.#candidateSide = new Int8Array(size);
    this.#candidateForce = new Float64Array(size);
  }
}
