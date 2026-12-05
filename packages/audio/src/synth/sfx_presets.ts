/**
 * The SFX Presets a Game can play (M14 contract §9.4): the shipped presets plus the Game's own,
 * defined from options, the Project Definition or at runtime. Shipped presets cannot be replaced
 * (TAE9807); a Game preset of another name can shadow one in a `feel.*` role.
 *
 * @module
 */

import type { SfxPreset } from "@toyart/procgen";
import { SHIPPED_SFX_PRESETS, validateSfxPreset } from "@toyart/procgen/sfx";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** The shipped and Game SFX Presets by name. */
export class SfxPresetRegistry {
  readonly #shipped: Readonly<Record<string, SfxPreset>>;
  readonly #game = new Map<string, SfxPreset>();
  #names: readonly string[];
  readonly #listeners: ((name: string) => void)[] = [];

  /** `shipped` defaults to {@link SHIPPED_SFX_PRESETS}. */
  constructor(shipped: Readonly<Record<string, SfxPreset>> = SHIPPED_SFX_PRESETS) {
    this.#shipped = shipped;
    this.#names = Object.keys(shipped).sort();
  }

  /**
   * Defines or replaces a Game preset: validated (TAE7950), TAE9807 for a shipped name. Listeners
   * hear the name so cached variants are dropped.
   */
  define(preset: SfxPreset): void {
    const valid = validateSfxPreset(preset);
    if (Object.hasOwn(this.#shipped, valid.name)) {
      throw audioRuntimeErrors.sfxPresetClash({ name: valid.name });
    }
    const isNew = !this.#game.has(valid.name);
    this.#game.set(valid.name, valid);
    if (isNew) this.#names = [...this.#names, valid.name].sort();
    for (const listener of this.#listeners) listener(valid.name);
  }

  /** The preset named `name`, or null. */
  get(name: string): SfxPreset | null {
    return this.#game.get(name) ??
      (Object.hasOwn(this.#shipped, name) ? this.#shipped[name] : null);
  }

  /** True for a shipped preset name. */
  isShipped(name: string): boolean {
    return Object.hasOwn(this.#shipped, name);
  }

  /** Every preset name, sorted (the same array until a new name is defined). */
  names(): readonly string[] {
    return this.#names;
  }

  /** Calls `listener` with the name of every (re)defined preset. */
  onDefine(listener: (name: string) => void): void {
    this.#listeners.push(listener);
  }
}
