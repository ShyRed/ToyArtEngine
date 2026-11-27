/**
 * Quality Presets (REN-01): what each level changes in M01. Pure.
 *
 * @module
 */

/** A Quality Preset name ("auto" is resolved by engine before it reaches render). */
export type QualityLevel = "low" | "medium" | "high";
/** What a Quality Preset changes in M01 (style-system.md "Quality presets"). */
export interface QualitySettings {
  /** high 2, medium 1.5, low 1. */
  readonly pixelRatioCap: number;
  /** high 2048, medium 1024, low 0 (= shadow maps off). */
  readonly shadowMapSize: number;
  /** high 8, medium 4, low 1. */
  readonly maxLocalLights: number;
}

const QUALITY_SETTINGS: Readonly<Record<QualityLevel, QualitySettings>> = {
  high: Object.freeze({ pixelRatioCap: 2, shadowMapSize: 2048, maxLocalLights: 8 }),
  medium: Object.freeze({ pixelRatioCap: 1.5, shadowMapSize: 1024, maxLocalLights: 4 }),
  low: Object.freeze({ pixelRatioCap: 1, shadowMapSize: 0, maxLocalLights: 1 }),
};

/** The settings of a Quality Preset (a frozen, shared object). */
export function qualitySettings(level: QualityLevel): QualitySettings {
  return QUALITY_SETTINGS[level];
}
