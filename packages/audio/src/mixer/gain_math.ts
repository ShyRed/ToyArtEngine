/**
 * Pure gain arithmetic of the mixer (M14 contract §5.2): dB conversions and the effective gain
 * of a Bus from its stages (settings, Audio Feel, Game trim, snapshot, mute).
 *
 * @module
 */

/** Linear gain of `db` decibels (`-Infinity` → 0). */
export function dbToGain(db: number): number {
  return db === -Infinity ? 0 : Math.pow(10, db / 20);
}

/** Decibels of a linear gain (0 or less → `-Infinity`). */
export function gainToDb(gain: number): number {
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

/** The stages that make up one Bus's effective gain. */
export interface BusStages {
  /** Settings volume, linear 0..1 (0 = mute). */
  readonly settingsVolume: number;
  /** Audio Feel trim, dB. */
  readonly feelDb: number;
  /** The Game's own trim, dB. */
  readonly gameDb: number;
  /** Active snapshot volume, dB. */
  readonly snapshotDb: number;
  readonly muted: boolean;
}

/**
 * Effective Bus gain in dB: settings volume (as dB) + Audio Feel trim + Game trim + snapshot;
 * `-Infinity` when muted or the settings volume is 0.
 */
export function effectiveBusDb(stages: BusStages): number {
  if (stages.muted || !(stages.settingsVolume > 0)) return -Infinity;
  return gainToDb(Math.min(stages.settingsVolume, 1)) + stages.feelDb + stages.gameDb +
    stages.snapshotDb;
}

/** The lower of two low-pass cutoffs where 0 means "off" (open is `openHz`). */
export function combineLowpass(a: number, b: number, openHz: number): number {
  const first = a > 0 ? a : openHz;
  const second = b > 0 ? b : openHz;
  return Math.min(first, second, openHz);
}
