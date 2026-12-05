/**
 * Checks of mixer data at the API edge (M14 contract §5.3, §5.4): duck rules and Mix Snapshots
 * from `AudioOptions` and from `game.audio.mixer`. A value an `AudioParam` method would throw on
 * (NaN, ±Infinity, a negative time) never reaches the graph: the bad entry is dropped with
 * TAE9809.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { audioErrors } from "../audio_errors.ts";
import {
  BUS_NAMES,
  type BusName,
  type DuckRule,
  type MixSnapshot,
  PLAY_BUS_NAMES,
  type PlayBusName,
} from "../audio_types.ts";

/** What a valid duck rule is, for TAE9809. */
const DUCK_RULE_EXPECTED =
  "a DuckRule with play Buses as trigger and target, a finite amountDb and finite attackS and " +
  "releaseS of at least 0 (the rule is dropped)";
/** What a valid snapshot is, for TAE9809. */
const SNAPSHOT_EXPECTED =
  "a MixSnapshot whose Bus stages have a finite volumeDb and a finite lowpassHz of at least 0 " +
  "(the snapshot is ignored)";

/** True when `rule` can be scheduled. */
export function isValidDuckRule(rule: unknown): rule is DuckRule {
  if (rule === null || typeof rule !== "object") return false;
  const value = rule as Record<string, unknown>;
  return PLAY_BUS_NAMES.includes(value.trigger as PlayBusName) &&
    PLAY_BUS_NAMES.includes(value.target as PlayBusName) &&
    isFiniteNumber(value.amountDb) &&
    isFiniteNumber(value.attackS) && (value.attackS as number) >= 0 &&
    isFiniteNumber(value.releaseS) && (value.releaseS as number) >= 0;
}

/** True when every stage of `snapshot` can be applied. */
export function isValidSnapshot(snapshot: unknown): snapshot is MixSnapshot {
  if (snapshot === null || typeof snapshot !== "object") return false;
  const buses = (snapshot as { buses?: unknown }).buses;
  if (buses === null || typeof buses !== "object") return false;
  for (const [name, stage] of Object.entries(buses)) {
    if (!BUS_NAMES.includes(name as BusName)) return false;
    if (stage === undefined) continue;
    if (stage === null || typeof stage !== "object") return false;
    const { volumeDb, lowpassHz } = stage as Record<string, unknown>;
    if (volumeDb !== undefined && !isFiniteNumber(volumeDb)) return false;
    if (lowpassHz !== undefined && !(isFiniteNumber(lowpassHz) && lowpassHz >= 0)) return false;
  }
  return true;
}

/** The valid rules of `rules`; each invalid one logs TAE9809 (`source` names the call). */
export function validDuckRules(
  rules: readonly DuckRule[],
  source: string,
  log: Logger,
): DuckRule[] {
  const valid: DuckRule[] = [];
  rules.forEach((rule, index) => {
    if (isValidDuckRule(rule)) valid.push(rule);
    else {
      log.warn(audioErrors.invalidAudioOption({
        option: `${source}[${index}]`,
        value: describe(rule),
        expected: DUCK_RULE_EXPECTED,
      }));
    }
  });
  return valid;
}

/** True when `snapshot` is valid; otherwise logs TAE9809 (`source` names the call). */
export function checkSnapshot(snapshot: unknown, source: string, log: Logger): boolean {
  if (isValidSnapshot(snapshot)) return true;
  log.warn(audioErrors.invalidAudioOption({
    option: source,
    value: describe(snapshot),
    expected: SNAPSHOT_EXPECTED,
  }));
  return false;
}

/** The valid snapshots of `snapshots`; each invalid one logs TAE9809. */
export function validSnapshots(
  snapshots: Readonly<Record<string, MixSnapshot>>,
  source: string,
  log: Logger,
): Record<string, MixSnapshot> {
  const valid: Record<string, MixSnapshot> = {};
  for (const [name, snapshot] of Object.entries(snapshots)) {
    if (checkSnapshot(snapshot, `${source}.${name}`, log)) valid[name] = snapshot;
  }
  return valid;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** A short text of a value for a message (JSON drops NaN and Infinity, so they are spelled). */
function describe(value: unknown): string {
  try {
    return JSON.stringify(
      value,
      (_key, item) => typeof item === "number" && !Number.isFinite(item) ? String(item) : item,
    ) ?? String(value);
  } catch {
    return String(value);
  }
}
