/**
 * Presentation helpers shared by the kit features (M16 contract §5, §6, §8): a Particle Preset
 * burst, a Sound Reference and a haptic tick, each skipped quietly when the name is empty or not a
 * known preset or Sound Reference (a typo in content must not stop a Tick). Unknown names log one
 * warning per name. None of them change simulation state.
 *
 * @module
 */

import { type EntityId, getLogger, type Vec3, type World } from "@toyart/core";
import { tryParseSoundRef } from "@toyart/audio";
import { emitParticles, PARTICLE_PRESET_NAMES, type ParticlePresetName } from "@toyart/render";
import { linkedGame } from "../../game_link.ts";

const log = getLogger("engine");
/** Names already warned about (one warning per name per program). */
const warned = new Set<string>();

function warnOnce(kind: string, name: string): void {
  const key = `${kind}:${name}`;
  if (warned.has(key)) return;
  warned.add(key);
  log.warn(`Gameplay Kit: "${name}" is not a ${kind}; nothing plays.`);
}

/** True when `name` is one of the shipped Particle Presets. */
export function isParticlePreset(name: string): name is ParticlePresetName {
  return (PARTICLE_PRESET_NAMES as readonly string[]).includes(name);
}

/** Emits a burst of the Particle Preset `vfx` at `position`; "" plays nothing. */
export function playKitVfx(world: World, vfx: string, position: Readonly<Vec3>): void {
  if (vfx === "") return;
  if (!isParticlePreset(vfx)) return warnOnce("Particle Preset", vfx);
  emitParticles(world, vfx, position);
}

/** Plays the Sound Reference `sfx` at `position` through `game.audio`; "" plays nothing. */
export function playKitSfx(world: World, sfx: string, position: Readonly<Vec3>): void {
  if (sfx === "") return;
  if (tryParseSoundRef(sfx) === null) return warnOnce("Sound Reference", sfx);
  const game = linkedGame(world);
  if (game === null) return;
  game.audio.play(sfx, { position });
}

/** Rumbles the gamepad of the Local Player driving `actor` (its `playerInput.slot`), if any. */
export function playKitHaptic(world: World, actor: EntityId, effect: "tick" | "thud"): void {
  const slot = world.get(actor)?.playerInput?.slot;
  if (slot === undefined) return;
  if (!world.registry.resources().some((resource) => resource.name === "haptics")) return;
  world.resource("haptics").play(effect, { slot });
}
