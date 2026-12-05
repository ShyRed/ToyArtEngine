/**
 * Waits on simulation state instead of wall time, for the e2e tests whose pages run slowly
 * (`large_coords.e2e.ts`): two pages in one headless browser share one SwiftShader GPU process, so
 * a page may draw a Frame only every 0.5–1 s, and the catch-up limit (TAE1105) then runs at most 5
 * Ticks per Frame. Wall-clock sampling sees no change between two Frames and takes a falling
 * character for a resting one; these helpers count Ticks (`__toyart.state().tick`) and sample once
 * per animation frame. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration

/** Ticks per simulated second (the core default `tickRate`, which the sandbox keeps). */
export const TICKS_PER_SECOND = 60;

/** Whose position a rest check follows. */
export type RestSubject =
  /** The page's own Player Character: grounded (`characterState.grounded`) and still. */
  | { readonly kind: "own" }
  /** The Remote Copy of the Player Character `owner` owns: still. */
  | { readonly kind: "remote"; readonly owner: number };

/** Options of {@link waitForRest}. */
export interface RestOptions {
  /** Ticks the subject must stay within {@link RestOptions.toleranceM} (default 30 = 0.5 s). */
  readonly ticks?: number;
  /** Largest movement on any axis that still counts as resting, m (default 0.001). */
  readonly toleranceM?: number;
  /** Wall-clock limit, ms (default 120 000: a slow page simulates about 10 Ticks per second). */
  readonly timeoutMs?: number;
}

/** Waits (each animation frame) until the page's Tick is at least `ticks` past the current one. */
export async function waitTicks(page: Page, ticks: number, timeoutMs = 60_000): Promise<void> {
  await page.evaluate(
    ([count, timeout]) =>
      new Promise<void>((resolve, reject) => {
        // deno-lint-ignore no-window
        const toyart = window.__toyart!;
        const end = toyart.state().tick + count;
        const deadline = performance.now() + timeout;
        const next = () => {
          if (toyart.state().tick >= end) resolve();
          else if (performance.now() > deadline) {
            reject(new Error(`${count} Ticks did not pass within ${timeout} ms`));
          } else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    [ticks, timeoutMs] as const,
  );
}

/**
 * Waits until `subject` rests: for `ticks` Ticks it moves less than `toleranceM` on every axis,
 * and the own character is grounded the whole time. Throws with the last state on timeout.
 */
export async function waitForRest(
  page: Page,
  who: string,
  subject: RestSubject,
  options: RestOptions = {},
): Promise<void> {
  const ticks = options.ticks ?? 30;
  const tolerance = options.toleranceM ?? 0.001;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const failure = await page.evaluate(
    ([subject, ticks, tolerance, timeout]) =>
      new Promise<string | null>((resolve) => {
        // deno-lint-ignore no-window
        const toyart = window.__toyart!;
        type Sample = { x: number; y: number; z: number; grounded: boolean; mode: string };
        const sample = (): Sample | null => {
          if (subject.kind === "own") {
            const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
            if (id === undefined) return null;
            const { position } = toyart.get(id, "transform") as { position: Sample };
            const state = toyart.get(id, "characterState") as
              | { grounded: boolean; mode: string }
              | undefined;
            return { ...position, grounded: state?.grounded ?? false, mode: state?.mode ?? "none" };
          }
          const copy = toyart.room.entities().find((entry) =>
            entry.remote && entry.owner === subject.owner && entry.entity !== null
          );
          if (copy === undefined || copy.entity === null) return null;
          const { position } = toyart.get(copy.entity, "transform") as { position: Sample };
          return { ...position, grounded: true, mode: "remote" };
        };
        const deadline = performance.now() + timeout;
        let anchor: Sample | null = null;
        let anchorTick = -1;
        let last: Sample | null = null;
        const next = () => {
          const now = sample();
          const tick = toyart.state().tick;
          last = now;
          const still = now !== null && now.grounded && anchor !== null &&
            Math.abs(now.x - anchor.x) < tolerance && Math.abs(now.y - anchor.y) < tolerance &&
            Math.abs(now.z - anchor.z) < tolerance;
          if (!still) {
            anchor = now !== null && now.grounded ? now : null;
            anchorTick = tick;
          } else if (tick - anchorTick >= ticks) {
            resolve(null);
            return;
          }
          if (performance.now() > deadline) {
            resolve(`last ${JSON.stringify(last)} at Tick ${tick}`);
            return;
          }
          requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    [subject, ticks, tolerance, timeoutMs] as const,
  );
  if (failure !== null) {
    throw new Error(
      `${who} did not rest (grounded, < ${tolerance} m for ${ticks} Ticks) within ` +
        `${timeoutMs} ms: ${failure}`,
    );
  }
}

/**
 * Max − min of the own character's y over `ticks` Ticks, sampled every animation frame, and
 * whether it stayed grounded throughout.
 */
export function restSpread(
  page: Page,
  ticks: number,
  timeoutMs = 120_000,
): Promise<{ readonly spread: number; readonly grounded: boolean; readonly frames: number }> {
  return page.evaluate(
    ([count, timeout]) =>
      new Promise((resolve, reject) => {
        // deno-lint-ignore no-window
        const toyart = window.__toyart!;
        const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
        const end = toyart.state().tick + count;
        const deadline = performance.now() + timeout;
        let min = Infinity;
        let max = -Infinity;
        let grounded = true;
        let frames = 0;
        const next = () => {
          const { position } = toyart.get(id, "transform") as { position: { y: number } };
          const state = toyart.get(id, "characterState") as { grounded: boolean } | undefined;
          min = Math.min(min, position.y);
          max = Math.max(max, position.y);
          grounded &&= state?.grounded ?? false;
          frames++;
          if (toyart.state().tick >= end) resolve({ spread: max - min, grounded, frames });
          else if (performance.now() > deadline) {
            reject(new Error(`${count} Ticks did not pass within ${timeout} ms`));
          } else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    [ticks, timeoutMs] as const,
  );
}
