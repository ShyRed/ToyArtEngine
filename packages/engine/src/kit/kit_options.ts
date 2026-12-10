/**
 * Options of the Gameplay Kit Plugin (M16 contract §3.1): the feature list, the TUNED defaults and
 * their validation (TAE9031). Every feature factory receives the resolved options.
 *
 * @module
 */

import { kitErrors } from "./kit_errors.ts";

/** Every kit feature; `createKitPlugin` installs all of them unless `features` narrows it. */
export type KitFeature =
  | "interaction"
  | "pickups"
  | "checkpoints"
  | "signals"
  | "combat"
  | "npc"
  | "nav"
  | "spawners"
  | "enemies"
  | "dialogue"
  | "building"
  | "transformations"
  | "decals";

/** Every {@link KitFeature}, in installation order. */
export const KIT_FEATURES: readonly KitFeature[] = /* @__PURE__ */ Object.freeze([
  "interaction",
  "pickups",
  "checkpoints",
  "signals",
  "combat",
  "npc",
  "nav",
  "spawners",
  "enemies",
  "dialogue",
  "building",
  "transformations",
  "decals",
]);

/** Features another feature needs; `createKitPlugin` adds them (enemies → combat, npc → nav). */
export const KIT_FEATURE_DEPENDENCIES: Readonly<
  Partial<Record<KitFeature, readonly KitFeature[]>>
> = Object.freeze({
  enemies: ["combat"],
  npc: ["nav"],
});

/** Options of `createKitPlugin` and the `kitPlugins` factories. */
export interface KitOptions {
  /** Default: all; dependencies are added (enemies → combat, npc → nav). */
  readonly features?: readonly KitFeature[];
  /** Hit-stop length in ms; default 60 (`KIT_DEFAULTS.hitStopMs`, TUNED), 0 turns it off. */
  readonly hitStopMs?: number;
  /** The respawn sequence in seconds: fade out 0.25, hold 0.15, fade in 0.25. */
  readonly respawn?: {
    readonly fadeOutS?: number;
    readonly holdS?: number;
    readonly fadeInS?: number;
  };
  /** Interaction prompts: at most `maxPrompts` at once (default 4, one per Local Player). */
  readonly interaction?: { readonly maxPrompts?: number };
}

/** The kit's TUNED numbers, each in one named place. */
export const KIT_DEFAULTS: Readonly<{
  /** Hit-stop length (ms). */
  hitStopMs: 60;
  /** Client hint of the server's `Gameplay:PickupTolerance` added to `collectRadiusM` (m). */
  pickupToleranceM: 1.5;
  /** Default `interactable.rangeM` (m). */
  interactRangeM: 1.5;
  /** Respawn fade out (s). */
  respawnFadeOutS: 0.25;
  /** Respawn hold while black (s). */
  respawnHoldS: 0.15;
  /** Respawn fade in (s). */
  respawnFadeInS: 0.25;
  /** Prompts shown at once (one per Local Player). */
  maxPrompts: 4;
  /** Camera trauma added by an online hit (instead of a hit-stop). */
  impactTrauma: 0.2;
  /** Distance the target of a `pathTo` NPC must move before a new search (m). */
  repathDistanceM: 1;
}> = Object.freeze({
  hitStopMs: 60,
  pickupToleranceM: 1.5,
  interactRangeM: 1.5,
  respawnFadeOutS: 0.25,
  respawnHoldS: 0.15,
  respawnFadeInS: 0.25,
  maxPrompts: 4,
  impactTrauma: 0.2,
  repathDistanceM: 1,
});

/** {@link KitOptions} with every default filled in and dependencies added. */
export interface ResolvedKitOptions {
  /** The installed features in {@link KIT_FEATURES} order, dependencies included. */
  readonly features: readonly KitFeature[];
  readonly hitStopMs: number;
  readonly respawn: { readonly fadeOutS: number; readonly holdS: number; readonly fadeInS: number };
  readonly interaction: { readonly maxPrompts: number };
}

/** Checks `options` (TAE9031) and fills in the defaults; adds feature dependencies. */
export function resolveKitOptions(options: KitOptions = {}): ResolvedKitOptions {
  const requested = options.features ?? KIT_FEATURES;
  if (!Array.isArray(requested)) {
    throw kitErrors.invalidKitOption({
      option: "features",
      value: String(requested),
      expected: "an array of kit feature names",
    });
  }
  const wanted = new Set<KitFeature>();
  const add = (feature: KitFeature): void => {
    if (wanted.has(feature)) return;
    wanted.add(feature);
    for (const dependency of KIT_FEATURE_DEPENDENCIES[feature] ?? []) add(dependency);
  };
  for (const feature of requested) {
    if (!KIT_FEATURES.includes(feature)) {
      throw kitErrors.invalidKitOption({
        option: "features",
        value: JSON.stringify(feature),
        expected: `one of ${KIT_FEATURES.join(", ")}`,
      });
    }
    add(feature);
  }
  return {
    features: KIT_FEATURES.filter((feature) => wanted.has(feature)),
    hitStopMs: nonNegative("hitStopMs", options.hitStopMs, KIT_DEFAULTS.hitStopMs),
    respawn: {
      fadeOutS: nonNegative(
        "respawn.fadeOutS",
        options.respawn?.fadeOutS,
        KIT_DEFAULTS.respawnFadeOutS,
      ),
      holdS: nonNegative("respawn.holdS", options.respawn?.holdS, KIT_DEFAULTS.respawnHoldS),
      fadeInS: nonNegative(
        "respawn.fadeInS",
        options.respawn?.fadeInS,
        KIT_DEFAULTS.respawnFadeInS,
      ),
    },
    interaction: { maxPrompts: maxPrompts(options.interaction?.maxPrompts) },
  };
}

function nonNegative(option: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw kitErrors.invalidKitOption({
      option,
      value: String(value),
      expected: "a finite number >= 0",
    });
  }
  return value;
}

function maxPrompts(value: number | undefined): number {
  if (value === undefined) return KIT_DEFAULTS.maxPrompts;
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw kitErrors.invalidKitOption({
      option: "interaction.maxPrompts",
      value: String(value),
      expected: "an integer from 1 to 4",
    });
  }
  return value;
}
