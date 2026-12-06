/**
 * The M20 local co-op e2e test (contract §13.2, §15.1; own CI shard `coop`, Vite preview only): the
 * built sandbox's co-op yard (`?level=coopYard`) in SwiftShader Chromium with two fake
 * standard-mapping gamepads (`coop_pads.ts`). One page, in order:
 *
 * 1. Join (exit 2): after Player 1 used pad 0, South on pad 1 joins Player 2 within one Frame; its
 *    Character spawns, and its HUD panel and "P2" badge appear.
 * 2. Exclusive pads (exit 1): pad 0's stick moves only Character 1.
 * 3. Group Camera (exit 3): as the Players walk apart the camera distance grows, and it stops at
 *    the limit (the base distance × `maxDistanceScale`); they keep walking away for seconds and the
 *    `push` rule holds both at the frame's edge: the framing never reaches `atLimit` and nobody is
 *    respawned.
 * 4. Off-screen arrow: with Player 1 teleported far away, Player 2 is outside the frame and gets
 *    an arrow.
 * 5. Device loss (exit 2): unplugging pad 1 marks Player 2 `deviceLost`, shows the reconnect prompt
 *    in its panel and stops Character 2; replugging and South restore it and it walks again.
 * 6. No console errors.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { GROUP_CAMERA_DEFAULTS, type LocalPlayersAutomation } from "@toyart/engine";
import { installTwoPads, pads, SOUTH } from "./coop_pads.ts";
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { waitTicks } from "./simulation_waits.ts";

const QUERY = "level=coopYard&renderer=webgl2&quality=low&automation=1&ui=0";
/** Small, so SwiftShader keeps up; the test reads DOM and simulation state, no pixels. */
const VIEWPORT = { width: 640, height: 360 } as const;

/** What the test reads from the page. */
interface CoopGlobals {
  __toyart?: { localPlayers: LocalPlayersAutomation; state(): { tick: number } };
  game?: { world: { get(id: number): { transform?: { position: { x: number; z: number } } } } };
}

/** `__toyart.localPlayers.players()`. */
function players(page: Page) {
  return page.evaluate(() =>
    (globalThis as unknown as CoopGlobals).__toyart!.localPlayers.players().map((player) => ({
      ...player,
    }))
  );
}

/** The ground position of Local Player `slot`'s Character. */
function characterXZ(page: Page, slot: number): Promise<{ x: number; z: number }> {
  return page.evaluate((s) => {
    const globals = globalThis as unknown as CoopGlobals;
    const id = globals.__toyart!.localPlayers.players().find((p) => p.slot === s)?.character;
    if (id === null || id === undefined) throw new Error(`Player ${s + 1} has no Character`);
    const position = globals.game!.world.get(Number(id)).transform!.position;
    return { x: position.x, z: position.z };
  }, slot);
}

/** `__toyart.localPlayers.framing()`. */
function framing(page: Page) {
  return page.evaluate(() =>
    (globalThis as unknown as CoopGlobals).__toyart!.localPlayers.framing()
  );
}

/** Ticks both Players walk away from each other in step 3 (the limit comes after about 160). */
const APART_TICKS = 360;

/** What {@link walkApart} saw. */
interface WalkApart {
  /** The largest framing distance. */
  readonly farthest: number;
  /** True when a Tick framing reached its limit (push let the group spread past it). */
  readonly sawAtLimit: boolean;
  /** The largest ground distance a Character moved between two animation frames. */
  readonly biggestJump: number;
}

/** Samples the framing and both Characters every animation frame for `ticks` Ticks. */
function walkApart(page: Page, ticks: number): Promise<WalkApart> {
  return page.evaluate(
    (count) =>
      new Promise<WalkApart>((resolve) => {
        const globals = globalThis as unknown as CoopGlobals;
        const toyart = globals.__toyart!;
        const positions = () =>
          toyart.localPlayers.players().map((player) => {
            const position = globals.game!.world.get(Number(player.character)).transform!.position;
            return { x: position.x, z: position.z };
          });
        const end = toyart.state().tick + count;
        let last = positions();
        const seen = { farthest: 0, sawAtLimit: false, biggestJump: 0 };
        const sample = () => {
          const f = toyart.localPlayers.framing();
          if (f !== null) {
            seen.farthest = Math.max(seen.farthest, f.distance);
            seen.sawAtLimit ||= f.atLimit;
          }
          const now = positions();
          now.forEach((p, i) => {
            const jump = Math.hypot(p.x - last[i].x, p.z - last[i].z);
            seen.biggestJump = Math.max(seen.biggestJump, jump);
          });
          last = now;
          if (toyart.state().tick >= end) resolve(seen);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    ticks,
  );
}

/** Waits (per animation frame) until `selector` matches a rendered element, or throws. */
async function waitForVisible(page: Page, selector: string): Promise<void> {
  await page.waitForFunction(
    (s) => {
      const element = document.querySelector(s);
      if (element === null) return false;
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    },
    selector,
    { polling: "raf", timeout: 30_000 },
  );
}

/** Presses South on `pad`, counts animation frames until `ready` holds, then releases. */
async function pressSouthAndCountFrames(
  page: Page,
  pad: number,
  ready: "joined" | "restored",
): Promise<number> {
  const frames = await page.evaluate(
    ([index, button, wanted]) =>
      new Promise<number>((resolve, reject) => {
        const globals = globalThis as unknown as CoopGlobals & {
          __pads: { press(pad: number, button: number): void };
        };
        const done = () => {
          const list = globals.__toyart!.localPlayers.players();
          return wanted === "joined"
            ? list.length === 2
            : list.some((p) => p.slot === 1 && p.state === "active");
        };
        globals.__pads.press(index, button);
        let count = 0;
        const next = () => {
          count += 1;
          if (done()) resolve(count);
          else if (count > 120) reject(new Error(`no ${wanted} Player after 120 frames`));
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    [pad, SOUTH, ready] as const,
  );
  await waitTicks(page, 2);
  await pads(page, "release", pad, SOUTH);
  return frames;
}

Deno.test({
  name: "M20 local co-op: pad joins, exclusive pads, Group Camera limit, arrows and device loss",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      await installTwoPads(page);
      await page.goto(`${baseUrl}/?${QUERY}`);
      await waitUntilReady(page, consoleErrors);
      await waitTicks(page, 10);
      assertEquals((await players(page)).length, 1);

      // 1. Player 1 uses pad 0 first (a pad press before any device use goes to Player 1).
      await pads(page, "press", 0, SOUTH);
      await waitTicks(page, 3);
      await pads(page, "release", 0, SOUTH);
      await waitTicks(page, 30);
      const joinFrames = await pressSouthAndCountFrames(page, 1, "joined");
      // The engine polls at the start of its Frame; a test callback may run just before it.
      assert(joinFrames <= 2, `Player 2 joined after ${joinFrames} frames`);
      const joined = (await players(page)).find((player) => player.slot === 1)!;
      assertEquals(joined.device, "gamepad:1");
      assertEquals(joined.state, "active");
      await waitTicks(page, 5);
      assert((await players(page))[1].character !== null, "Character 2 spawned");
      await waitForVisible(page, '.toy-player-hud[data-player="2"]');
      await waitForVisible(page, '.toy-player-badge[data-player="2"]');

      // 2. Pad 0 moves Character 1 only.
      const before1 = await characterXZ(page, 0);
      const before2 = await characterXZ(page, 1);
      await pads(page, "stick", 0, -1, 0);
      await waitTicks(page, 30);
      await pads(page, "stick", 0, 0, 0);
      await waitTicks(page, 20);
      const after1 = await characterXZ(page, 0);
      const after2 = await characterXZ(page, 1);
      assert(before1.x - after1.x > 1, `Character 1 walked left: ${before1.x} → ${after1.x}`);
      const drift = Math.hypot(after2.x - before2.x, after2.z - before2.z);
      assert(drift < 0.05, `Character 2 stayed (moved ${drift} m)`);

      // 3. Apart, the camera pulls back to its limit; push then holds both Players at the frame's
      //    edge while they keep walking away: never past the limit, nobody respawned.
      const base = (await framing(page))!.distance;
      await pads(page, "stick", 0, -1, 0);
      await pads(page, "stick", 1, 1, 0);
      const walk = await walkApart(page, APART_TICKS);
      const held = await characterXZ(page, 1);
      await waitTicks(page, 30);
      const stillHeld = await characterXZ(page, 1);
      await pads(page, "stick", 0, 0, 0);
      await pads(page, "stick", 1, 0, 0);
      const limit = base * GROUP_CAMERA_DEFAULTS.maxDistanceScale;
      assert(walk.farthest > base * 1.5, `the camera pulled back: ${base} → ${walk.farthest} m`);
      assert(
        walk.farthest <= limit + 1e-6,
        `and stopped at the limit ${limit} m: ${walk.farthest}`,
      );
      assertEquals(walk.sawAtLimit, false, "push kept both Players inside one frame");
      assert(walk.biggestJump < 3, `nobody was respawned (largest step ${walk.biggestJump} m)`);
      assert(
        stillHeld.x - held.x < 0.3,
        `Character 2 is held at the edge while it pushes outward: ${held.x} → ${stillHeld.x}`,
      );

      // 4. Player 1 far away on the other side: Player 2 is outside the frame and gets an arrow.
      //    Player 1 goes back before Ticks run on, so catch-up does not respawn Player 2.
      await page.evaluate(() =>
        (globalThis as unknown as { __toyart: { pause(): void } }).__toyart.pause()
      );
      const home = await characterXZ(page, 0);
      const teleport = (x: number, z: number) =>
        page.evaluate((line) =>
          (globalThis as unknown as {
            __toyart: { runCommand(line: string): Promise<{ ok: boolean; output: string }> };
          }).__toyart.runCommand(line), `teleport ${x} 0.6 ${z}`);
      const teleported = await teleport(-29, 3);
      assert(teleported.ok, teleported.output);
      await page.evaluate(() =>
        (globalThis as unknown as { __toyart: { step(n: number): void } }).__toyart.step(2)
      );
      await waitForVisible(page, '.toy-offscreen-arrow[data-player="2"]');
      const back = await teleport(home.x, home.z);
      assert(back.ok, back.output);
      await page.evaluate(() =>
        (globalThis as unknown as { __toyart: { step(n: number): void } }).__toyart.step(2)
      );
      await page.evaluate(() =>
        (globalThis as unknown as { __toyart: { resume(): void } }).__toyart.resume()
      );
      await waitTicks(page, 10);

      // 5. Unplugging pad 1: deviceLost, the reconnect prompt, Character 2 stops.
      await pads(page, "stick", 1, -1, 0);
      await waitTicks(page, 20);
      await pads(page, "connect", 1, false);
      await page.waitForFunction(
        () =>
          (globalThis as unknown as CoopGlobals).__toyart!.localPlayers.players()
            .some((p) => p.slot === 1 && p.state === "deviceLost"),
        undefined,
        { polling: "raf", timeout: 30_000 },
      );
      await waitForVisible(page, '.toy-player-hud[data-player="2"] .toy-player-prompt');
      await waitTicks(page, 20); // the controller decelerates
      const lostAt = await characterXZ(page, 1);
      await waitTicks(page, 30);
      const lostLater = await characterXZ(page, 1);
      const lostDrift = Math.hypot(lostLater.x - lostAt.x, lostLater.z - lostAt.z);
      assert(lostDrift < 0.05, `Character 2 stopped while its pad is gone (moved ${lostDrift} m)`);

      // Replug and press South: restored, the prompt goes, Character 2 walks again.
      await pads(page, "connect", 1, true);
      await waitTicks(page, 2);
      const restoreFrames = await pressSouthAndCountFrames(page, 1, "restored");
      assert(restoreFrames <= 2, `Player 2 restored after ${restoreFrames} frames`);
      assertEquals(await page.locator(".toy-player-prompt").count(), 0, "the prompt is gone");
      const restoredAt = await characterXZ(page, 1);
      await waitTicks(page, 30);
      const walked = await characterXZ(page, 1);
      assert(restoredAt.x - walked.x > 1, `Character 2 walks again: ${restoredAt.x} → ${walked.x}`);
      await pads(page, "stick", 1, 0, 0);

      // 6.
      assertEquals(consoleErrors, [], "no console errors");
    } finally {
      await browser.close();
    }
  },
});
