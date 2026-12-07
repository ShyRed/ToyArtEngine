/**
 * Applying one stage of a World Transformation Event (M16 contract §15.2) through a small effects
 * interface: the Game's (style, music, SFX, particles, Signals, patches by Stable ID) or a test's.
 * A stage applied late shortens its style transition by the time already past; a silent stage (the
 * final state of a late join) plays no SFX and no particles.
 *
 * @module
 */

import type { ComponentName, World } from "@toyart/core";
import { emitParticles, PARTICLE_PRESET_NAMES, type ParticlePresetName } from "@toyart/render";
import type { StyleSpec } from "@toyart/style";
import type { GameBase } from "../../game.ts";
import { hasResource, optionalResource } from "../npc/npc_world.ts";
import type { Signals } from "../signals/signals_resource.ts";
import type { WorldTransformationStage } from "./transformation_format.ts";

/** A stage's particle burst. */
export type TransformationBurst = NonNullable<WorldTransformationStage["particles"]>[number];
/** A stage's Component patch. */
export type TransformationPatch = NonNullable<WorldTransformationStage["patches"]>[number];
/** A stage's music changes. */
export type TransformationMusic = NonNullable<WorldTransformationStage["music"]>;

/** Where stage effects go. */
export interface TransformationEffects {
  style(spec: StyleSpec, durationS: number): void;
  music(music: TransformationMusic): void;
  sfx(sound: string): void;
  particles(burst: TransformationBurst): void;
  signal(name: string, on: boolean): void;
  patch(patch: TransformationPatch): void;
}

/** How a stage is applied. */
export interface ApplyStageOptions {
  /** Seconds since the stage was due (shortens the style transition); default 0. */
  readonly lateS?: number;
  /** True: no SFX and no particles (a late join's final state). */
  readonly silent?: boolean;
}

/** Applies every effect of `stage` in the order style, music, SFX, particles, Signals, patches. */
export function applyStage(
  effects: TransformationEffects,
  stage: WorldTransformationStage,
  options: ApplyStageOptions = {},
): void {
  if (stage.style !== undefined) {
    const { durationS, ...spec } = stage.style;
    effects.style(
      spec as unknown as StyleSpec,
      Math.max(0, (durationS ?? 0) - (options.lateS ?? 0)),
    );
  }
  if (stage.music !== undefined) effects.music(stage.music);
  if (!options.silent) {
    if (stage.sfx !== undefined) effects.sfx(stage.sfx);
    for (const burst of stage.particles ?? []) effects.particles(burst);
  }
  for (const [name, on] of Object.entries(stage.signals ?? {})) effects.signal(name, on);
  for (const patch of stage.patches ?? []) effects.patch(patch);
}

/**
 * The Game's effects: `game.style.transition`, `game.audio.music` (intensity, section, layers),
 * `game.audio.play` (2D), `emitParticles` (when the render Plugin registered `particleBurst`, and
 * for a known preset), the `signals` Resource (when installed) and patches of the Entity with the
 * Stable ID (data shallow-merged into the Component, or the Component removed; a missing Entity is
 * skipped).
 */
export function createGameEffects(world: World, game: GameBase): TransformationEffects {
  const particlesOn = world.registry.events().some((event) => event.name === "particleBurst");
  return {
    style(spec, durationS) {
      game.style.transition(spec, { durationS });
    },
    music(music) {
      const api = game.audio.music;
      if (music.intensity !== undefined) api.intensity = music.intensity;
      if (music.section !== undefined && api.score !== null) api.setSection(music.section);
      for (const [name, on] of Object.entries(music.layers ?? {})) api.setLayer(name, on);
    },
    sfx(sound) {
      game.audio.play(sound, { spatial: false });
    },
    particles(burst) {
      if (!particlesOn) return;
      if (!(PARTICLE_PRESET_NAMES as readonly string[]).includes(burst.preset)) return;
      const [x, y, z] = burst.position;
      emitParticles(world, burst.preset as ParticlePresetName, { x, y, z }, {
        ...(burst.count === undefined ? {} : { count: burst.count }),
      });
    },
    signal(name, on) {
      optionalResource<Signals>(world, "signals")?.set(name, on);
    },
    patch(patch) {
      if (!hasResource(world, "stableIds")) return;
      const id = world.resource("stableIds").get(patch.entity);
      const entity = id === undefined ? undefined : world.get(id);
      if (entity === undefined) return;
      const name = patch.component as ComponentName;
      if (patch.remove === true) {
        if (world.has(entity, name)) world.remove(entity, name);
        return;
      }
      const current = (entity as unknown as Record<string, unknown>)[name];
      const data = typeof current === "object" && current !== null
        ? { ...current, ...patch.data }
        : { ...patch.data };
      world.add(entity, name, data as never);
    },
  };
}
