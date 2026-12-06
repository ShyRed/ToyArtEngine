/**
 * Validation of the extra Local Player streams of an Input Recording v2 (M20 §7.1, §7.2): each
 * entry of `localPlayers` names a slot 1–3, a `joinTick` in `[0, ticks)`, an optional `leaveTick`
 * after it (at most `ticks`), and its own `actions`, `axes` and `devices`. A slot appears at most
 * once. Entry Ticks of a stream count from its `joinTick` (entry Tick 0 is the stream's first
 * latch), so they lie below `(leaveTick ?? ticks) - joinTick`.
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { checkStream, isRecord, problem } from "./recording_checks.ts";

/** Appends every problem of `streams` (the `localPlayers` member; undefined is valid). */
export function checkLocalPlayerStreams(
  streams: unknown,
  ticks: number,
  problems: ValidationProblem[],
): void {
  if (streams === undefined) return;
  if (!Array.isArray(streams)) {
    problem(problems, "localPlayers", "a list of Local Player streams", streams);
    return;
  }
  const seen = new Set<number>();
  streams.forEach((stream: unknown, index) => {
    const at = `localPlayers[${index}]`;
    if (!isRecord(stream)) {
      problem(problems, at, "a Local Player stream object", stream);
      return;
    }
    const slot = stream.slot;
    if (slot !== 1 && slot !== 2 && slot !== 3) {
      problem(problems, `${at}.slot`, "1, 2 or 3", slot);
    } else if (seen.has(slot)) {
      problem(problems, `${at}.slot`, `a slot no earlier stream uses (${slot} repeats)`, slot);
    } else {
      seen.add(slot);
    }
    const end = checkStreamTicks(at, stream, ticks, problems);
    checkStream(`${at}.`, stream, end, problems);
  });
}

/**
 * Checks `joinTick` and `leaveTick`; returns the stream's own Tick count (entry Ticks must lie
 * below it), or Infinity when the bounds are unusable (their problems are already reported).
 */
function checkStreamTicks(
  at: string,
  stream: Record<string, unknown>,
  ticks: number,
  problems: ValidationProblem[],
): number {
  const joinTick = stream.joinTick;
  const leaveTick = stream.leaveTick;
  const joinValid = Number.isSafeInteger(joinTick) && (joinTick as number) >= 0 &&
    (joinTick as number) < ticks;
  if (!joinValid) {
    problem(problems, `${at}.joinTick`, `an integer Tick in [0, ${ticks})`, joinTick);
  }
  if (leaveTick === undefined) {
    return joinValid ? ticks - (joinTick as number) : Infinity;
  }
  const leaveValid = Number.isSafeInteger(leaveTick) && (leaveTick as number) <= ticks &&
    (!joinValid || (leaveTick as number) > (joinTick as number));
  if (!leaveValid) {
    const after = joinValid ? `after joinTick (${joinTick})` : "after joinTick";
    problem(
      problems,
      `${at}.leaveTick`,
      `an integer Tick ${after} and at most ${ticks}`,
      leaveTick,
    );
  }
  return joinValid && leaveValid ? (leaveTick as number) - (joinTick as number) : Infinity;
}
