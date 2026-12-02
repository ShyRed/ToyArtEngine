/**
 * The run-mode smoke of the template's generated Level (M12 contract §15.2, exit criterion 4):
 * opens `/?level=level.yard` in the running Game, waits for `__toyart.critical.whenReady()`, walks
 * the Player Character forward for 2 s with automation input, aims a horizontal ray at the first
 * tree or rock proxy and checks the result with {@link criticalYardProblems}: Critical Data
 * revision >= 1, a tree or rock collider the ray hits at its surface, a walk of at least 1 m, the
 * character standing on the terrain and no console errors on the page.
 *
 * @module
 */

import type { Browser } from "playwright";
import { type CriticalYardObservation, criticalYardProblems } from "./template_smoke_checks.ts";

/** The template's generated Level. */
export const CRITICAL_YARD_LEVEL = "level.yard";

/** Walk time in Ticks (2 s at 60 Ticks per second). */
const WALK_TICKS = 120;

/** A World Position as the automation API returns it. */
interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The automation members the check reads (structural, so the tool needs no engine import). */
interface CriticalProbe {
  __toyart?: {
    state(): {
      ready: boolean;
      tick: number;
      room?: { status: string; roomId: string | null };
    };
    find(query: { with: readonly string[] }): number[];
    get(id: number, component: string): unknown;
    input: { setAxis(axis: string, value: { x: number; y: number }, options: object): void };
    raycast(
      origin: [number, number, number],
      direction: [number, number, number],
      maxDistance: number,
    ): { point: [number, number, number] } | null;
    critical: {
      whenReady(): Promise<void>;
      current(): { revision: number } | null;
      colliders(): readonly { kind: string; center: Vec3; size: Vec3 }[];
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
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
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
    const start = await page.evaluate((ticks) => {
      const toyart = (globalThis as unknown as CriticalProbe).__toyart!;
      const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
      const { position } = toyart.get(id, "transform") as { position: Vec3 };
      toyart.input.setAxis("move", { x: 0, y: 1 }, { ticks });
      return { x: position.x, z: position.z, tick: toyart.state().tick };
    }, WALK_TICKS);
    // Wait in simulated time: a slow software renderer stretches the 120 Ticks past 2 s of wall
    // time (the simulation slows down instead of spiralling, TAE1105).
    await page.waitForFunction(
      (until) => (globalThis as unknown as CriticalProbe).__toyart!.state().tick >= until,
      start.tick + WALK_TICKS + 10,
    );
    const walk = await page.evaluate(() => {
      const toyart = (globalThis as unknown as CriticalProbe).__toyart!;
      const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
      const { position } = toyart.get(id, "transform") as { position: Vec3 };
      const { height } = toyart.get(id, "characterController") as { height: number };
      const colliders = toyart.critical.colliders();
      // A horizontal ray along +x from 1 m outside the first tree or rock proxy, at its centre.
      const proxy = colliders.find((c) => c.kind === "capsule" || c.kind === "sphere");
      let proxyHitErrorM: number | null = null;
      if (proxy !== undefined) {
        const half = proxy.size.x / 2;
        const hit = toyart.raycast(
          [proxy.center.x - half - 1, proxy.center.y, proxy.center.z],
          [1, 0, 0],
          half + 2,
        );
        if (hit !== null) proxyHitErrorM = Math.abs(hit.point[0] - (proxy.center.x - half));
      }
      return {
        revision: toyart.critical.current()?.revision ?? 0,
        colliderKinds: colliders.map((collider) => collider.kind),
        feetY: position.y - height / 2,
        groundY: toyart.critical.heightAt(position.x, position.z),
        end: { x: position.x, z: position.z },
        proxyHitErrorM,
      };
    });
    const observation: CriticalYardObservation = {
      revision: walk.revision,
      colliderKinds: walk.colliderKinds,
      feetY: walk.feetY,
      groundY: walk.groundY,
      walkedM: Math.hypot(walk.end.x - start.x, walk.end.z - start.z),
      proxyHitErrorM: walk.proxyHitErrorM,
      consoleErrors,
    };
    const problems = criticalYardProblems(observation);
    if (problems.length > 0) {
      throw new Error(`${CRITICAL_YARD_LEVEL}:\n  ${problems.join("\n  ")}`);
    }
    console.log(
      `template:smoke: walked ${observation.walkedM.toFixed(1)} m on ${CRITICAL_YARD_LEVEL}'s ` +
        "generated terrain; a ray hit a tree or rock proxy",
    );
  } finally {
    await page.close();
  }
}
