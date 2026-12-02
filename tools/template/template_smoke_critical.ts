/**
 * The run-mode smoke of the template's generated Level (M12 contract §15.2, exit criterion 4):
 * opens `/?level=level.yard` in the running Game, waits for `__toyart.critical.whenReady()`, walks
 * the Player Character forward for 2 s with automation input and checks the result with
 * {@link criticalYardProblems}: Critical Data revision >= 1, a tree or rock collider, and the
 * character standing on the terrain.
 *
 * @module
 */

import type { Browser } from "playwright";
import { type CriticalYardObservation, criticalYardProblems } from "./template_smoke_checks.ts";

/** The template's generated Level. */
export const CRITICAL_YARD_LEVEL = "level.yard";

/** Walk time in Ticks (2 s at 60 Ticks per second). */
const WALK_TICKS = 120;

/** The automation members the check reads (structural, so the tool needs no engine import). */
interface CriticalProbe {
  __toyart?: {
    state(): { ready: boolean; room?: { status: string; roomId: string | null } };
    find(query: { with: readonly string[] }): number[];
    get(id: number, component: string): unknown;
    input: { setAxis(axis: string, value: { x: number; y: number }, options: object): void };
    critical: {
      whenReady(): Promise<void>;
      current(): { revision: number } | null;
      colliders(): readonly { kind: string }[];
      heightAt(x: number, z: number): number | null;
    };
  };
}

/** Runs the check in a new page of `browser`; throws with every problem. */
export async function checkCriticalYard(
  browser: Browser,
  origin: string,
  timeoutMs: number,
): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  try {
    page.setDefaultTimeout(timeoutMs);
    await page.goto(`${origin}/?level=${CRITICAL_YARD_LEVEL}`);
    await page.waitForFunction(() => {
      const state = (globalThis as unknown as CriticalProbe).__toyart?.state();
      return state?.ready === true && state.room?.status === "connected" &&
        state.room.roomId !== null;
    });
    await page.evaluate(() =>
      (globalThis as unknown as CriticalProbe).__toyart!.critical.whenReady()
    );
    await page.evaluate((ticks) => {
      (globalThis as unknown as CriticalProbe).__toyart!.input.setAxis("move", { x: 0, y: 1 }, {
        ticks,
      });
    }, WALK_TICKS);
    await page.waitForTimeout(2_500);
    const observation: CriticalYardObservation = await page.evaluate(() => {
      const toyart = (globalThis as unknown as CriticalProbe).__toyart!;
      const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
      const { position } = toyart.get(id, "transform") as {
        position: { x: number; y: number; z: number };
      };
      const { height } = toyart.get(id, "characterController") as { height: number };
      return {
        revision: toyart.critical.current()?.revision ?? 0,
        colliderKinds: toyart.critical.colliders().map((collider) => collider.kind),
        feetY: position.y - height / 2,
        groundY: toyart.critical.heightAt(position.x, position.z),
      };
    });
    const problems = criticalYardProblems(observation);
    if (problems.length > 0) {
      throw new Error(`${CRITICAL_YARD_LEVEL}:\n  ${problems.join("\n  ")}`);
    }
    console.log(`template:smoke: walked on ${CRITICAL_YARD_LEVEL}'s generated terrain`);
  } finally {
    await page.close();
  }
}
