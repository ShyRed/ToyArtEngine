/**
 * Structural reads of the audio Components the sound sources consume (M14 contract §10–§12).
 * The Component definitions live in `src/components/`; reading by name keeps the sound sources
 * free of a dependency on them (and on the Component type map).
 *
 * @module
 */

import type { ComponentName, Entity, Quat, Query, Vec3, World } from "@toyart/core";

/** `reverbZone` fields (§10). */
export interface ReverbZoneData {
  readonly shape: "box" | "sphere";
  readonly size: Readonly<Vec3>;
  readonly falloff: number;
  readonly preset: "toyBox" | "room" | "cave";
  /** -1 = the preset's default wet. */
  readonly wet: number;
  /** 0 = off. */
  readonly lowpassHz: number;
  readonly priority: number;
}

/** One `ambienceZone` emitter (§11). */
export interface AmbienceEmitterData {
  readonly sound: string;
  readonly minIntervalS: number;
  readonly maxIntervalS: number;
  readonly volumeDb: number;
  readonly volumeJitterDb: number;
  readonly minDistance: number;
  readonly maxDistance: number;
}

/** `ambienceZone` fields (§11). */
export interface AmbienceZoneData {
  readonly shape: "box" | "sphere";
  readonly size: Readonly<Vec3>;
  readonly falloff: number;
  /** Looping Sound Reference; empty = none. */
  readonly bed: string;
  readonly bedVolumeDb: number;
  readonly emitters: readonly AmbienceEmitterData[];
}

/** `impactSound` fields (§12). */
export interface ImpactSoundData {
  readonly surface: string;
  /** Overrides the Surface's sound; empty = by Surface. */
  readonly sound: string;
  readonly minForce: number;
  readonly maxForce: number;
  readonly volumeDb: number;
  readonly cooldownMs: number;
}

/** `transform` fields the zones read. */
export interface TransformData {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
}

/** The Query of Entities with all `names` (Component names the type map may not know yet). */
export function queryByName(world: World, names: readonly string[]): Query<ComponentName> {
  return world.query({ with: names as readonly ComponentName[] });
}

/** Component `name` of `entity`, or undefined. */
export function readComponent<T>(entity: Entity, name: string): T | undefined {
  return (entity as unknown as Readonly<Record<string, T | undefined>>)[name];
}

/** The Entity's Stable ID (`uid.value`), or null. */
export function stableIdOf(entity: Entity): string | null {
  const uid = readComponent<{ readonly value: unknown }>(entity, "uid");
  return typeof uid?.value === "string" && uid.value.length > 0 ? uid.value : null;
}
