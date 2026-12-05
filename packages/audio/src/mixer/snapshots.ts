/**
 * Mix Snapshots (M14 contract §5.4): named partial mixes, the shipped `pause` and `underwater`
 * plus the Game's own, one active at a time and applied to the Buses with a fade.
 *
 * @module
 */

import { SHIPPED_SNAPSHOTS, SNAPSHOT_FADE_S } from "../audio_constants.ts";
import { audioErrors } from "../audio_errors.ts";
import { BUS_NAMES, type MixSnapshot } from "../audio_types.ts";
import type { MixerBus } from "./bus.ts";

/** The known Mix Snapshots and the active one. */
export class Snapshots {
  readonly #definitions = new Map<string, MixSnapshot>(Object.entries(SHIPPED_SNAPSHOTS));
  #active: string | null = null;

  /** `extra` adds or replaces snapshots by name (`AudioOptions.snapshots`). */
  constructor(extra: Readonly<Record<string, MixSnapshot>> = {}) {
    for (const [name, snapshot] of Object.entries(extra)) this.define(name, snapshot);
  }

  /** The active snapshot's name. */
  get active(): string | null {
    return this.#active;
  }

  /** Every snapshot name. */
  names(): string[] {
    return [...this.#definitions.keys()];
  }

  /** Adds or replaces a snapshot (the active one re-applies on the next `set`). */
  define(name: string, snapshot: MixSnapshot): void {
    this.#definitions.set(name, snapshot);
  }

  /**
   * Makes `name` (or none) active: writes each Bus's snapshot stages and ramps them over `fadeS`
   * (default 0.3 s). Throws TAE9806 for an unknown name.
   */
  set(name: string | null, buses: Readonly<Record<string, MixerBus>>, fadeS?: number): void {
    const snapshot = name === null ? null : this.#definitions.get(name);
    if (snapshot === undefined) {
      throw audioErrors.unknownSnapshot({ name: String(name), candidates: this.names() });
    }
    this.#active = name;
    const fade = fadeS !== undefined && Number.isFinite(fadeS)
      ? Math.max(0, fadeS)
      : SNAPSHOT_FADE_S;
    for (const busName of BUS_NAMES) {
      const bus = buses[busName];
      const stage = snapshot?.buses[busName];
      bus.snapshotDb = stage?.volumeDb ?? 0;
      bus.snapshotLowpassHz = stage?.lowpassHz ?? 0;
      bus.apply(fade);
    }
  }
}
