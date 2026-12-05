/**
 * Reading `__toyart.audio.recentPlays()` (M14 §16.4) in the audio e2e tests: the record shape and
 * the plays that arrived between two reads of the 64-entry ring. Pure, no Playwright.
 *
 * @module
 */

/** One `recentPlays()` record (§16.4): Sound key, Bus, volume, pitch, Entity id or null, time. */
export interface AudioPlayRecord {
  readonly key: string;
  readonly bus: string;
  readonly volumeDb: number;
  readonly pitch: number;
  readonly entity: number | null;
  readonly time: number;
}

/** The records of `after` that are newer than the last record of `before` (a 64-entry ring). */
export function newPlays(
  before: readonly AudioPlayRecord[],
  after: readonly AudioPlayRecord[],
): AudioPlayRecord[] {
  if (before.length === 0) return [...after];
  const last = before[before.length - 1];
  for (let i = after.length - 1; i >= 0; i--) {
    const record = after[i];
    if (record.time === last.time && record.key === last.key && record.entity === last.entity) {
      return after.slice(i + 1);
    }
  }
  return [...after];
}

/** The loudest record of `key` played for `entity` among `plays`, or null when there is none. */
export function loudestPlay(
  plays: readonly AudioPlayRecord[],
  key: string,
  entity: number,
): AudioPlayRecord | null {
  let loudest: AudioPlayRecord | null = null;
  for (const play of plays) {
    if (play.key !== key || play.entity !== entity) continue;
    if (loudest === null || play.volumeDb > loudest.volumeDb) loudest = play;
  }
  return loudest;
}
