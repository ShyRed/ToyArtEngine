/**
 * QA-17 mobile emulation e2e (M18 contract §12, §17), Chromium with the phone of `perf_page.ts`
 * (390 × 844, `isMobile`, `hasTouch`, device scale 3) and a 4× CPU throttle:
 *
 * 1. `quality=auto` resolves to `low` and the frame cap targets 30 fps (coarse pointer, `low`);
 * 2. the `topDown` Touch Layout shows the stick and the A and B buttons where §12.2 puts them,
 *    with C hidden while no Action binds it;
 * 3. a drag on the stick moves the Player Character;
 * 4. a tap on a known Entity in the look zone emits `touchTapped` with that Entity;
 * 5. A jumps (in the side-scroller course: the top-down yard has jumping off);
 * 6. a Touch Layout override of A (Local Settings `input.touchLayout`, what the customisation
 *    Screen writes) moves it and persists across a reload; mirroring moves the stick to the right;
 * 7. at 200 % text no text of the open pause Screen clips.
 *
 * The frame rate is logged, not asserted.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { clippedTexts } from "./a11y_page.ts";
import {
  collectTouchTaps,
  nearestControl,
  recordedPointerEvents,
  recordPointerEvents,
  touchControls,
  TouchDriver,
  touchTaps,
} from "./mobile_touch.ts";
import { describeMainThread, startMainThreadLog } from "./main_thread_log.ts";
import {
  type AutomationPage,
  openAutomationPage,
  perf,
  PHONE_CONTEXT,
  PHONE_CPU_THROTTLE,
  SANDBOX_URL,
  throttleCpu,
  waitFrames,
} from "./perf_page.ts";

const VIEWPORT = PHONE_CONTEXT.viewport!;
const YARD_URL = `${SANDBOX_URL}/?level=topdownYard&quality=auto&automation=1`;
const COURSE_URL = `${SANDBOX_URL}/?level=platformerCourse&quality=auto&automation=1`;

/** Layout positions of the default buttons (§12.2). */
const BUTTON_A = { x: 0.88, y: 0.8 };
const BUTTON_B = { x: 0.76, y: 0.86 };
const BUTTON_C = { x: 0.8, y: 0.64 };

/** Opens `url` on the throttled phone. */
function openPhone(browser: Parameters<typeof openAutomationPage>[0], url: string) {
  return openAutomationPage(browser, url, {
    context: PHONE_CONTEXT,
    beforeGoto: (page, context) => throttleCpu(page, context, PHONE_CPU_THROTTLE),
  });
}

/** The position of the Entity named `name`. */
function positionOf(page: Page, name: string): Promise<{ x: number; y: number; z: number }> {
  return page.evaluate((entityName) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const [entity] = t.find({ name: entityName });
    return (t.get(entity, "transform") as { position: { x: number; y: number; z: number } })
      .position;
  }, name);
}

/** Waits until the touch layer has rendered its buttons. */
async function waitForTouchControls(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelectorAll(".toy-touch-button").length > 0);
}

async function withPhone(
  browser: Parameters<typeof openAutomationPage>[0],
  url: string,
  run: (opened: AutomationPage, touch: TouchDriver) => Promise<void>,
): Promise<void> {
  const opened = await openPhone(browser, url);
  try {
    const touch = await TouchDriver.attach(opened.page, opened.context);
    await run(opened, touch);
    assertEquals(opened.consoleErrors, []);
  } finally {
    await opened.close();
  }
}

/**
 * A point in the upper look zone covered by a meshed Entity, with that Entity, or null. The centre
 * of a screen rect is not always on the mesh (a Collectible gear has a hole in the middle), so the
 * point must pick the Entity itself. The canvas must also be the element at the point: the touch
 * zones listen on the canvas, and a world-anchored Overlay element over the Entity (the yard's goal
 * prompt once the Player Character walks near the flag) takes the touch instead, as it should.
 */
function lookZoneTarget(page: Page): Promise<{ entity: number; x: number; y: number } | null> {
  return page.evaluate((size) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const renderer = (globalThis as unknown as {
      game: { renderer: { pick(x: number, y: number): { entity: { id: number } } | null } };
    }).game.renderer;
    for (const entity of t.find({ with: ["mesh"] })) {
      const rect = t.screenRect(entity, size);
      if (rect === null || rect.width < 12 || rect.height < 12) continue;
      // The centre first, then a quarter of the way to each side (a ring has nothing at its centre).
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) {
        const x = rect.x + rect.width * fx;
        const y = rect.y + rect.height * fy;
        const inZone = x > size.width * 0.6 && x < size.width * 0.95 && y > 40 &&
          y < size.height * 0.5;
        if (!inZone || !(document.elementFromPoint(x, y) instanceof HTMLCanvasElement)) continue;
        if (renderer.pick(x, y)?.entity.id === entity) return { entity, x, y };
      }
    }
    return null;
  }, VIEWPORT);
}

/**
 * A look zone target whose screen point holds still over a few Frames. After the stick drag the
 * Player Character slows down and the camera follows it, so a point read at once can be off its
 * Entity by the time the tap lands; this waits on the rendered state instead of a fixed delay.
 */
async function settledLookZoneTarget(page: Page) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const first = await lookZoneTarget(page);
    await waitFrames(page, 3);
    const second = await lookZoneTarget(page);
    if (
      first !== null && second !== null && first.entity === second.entity &&
      Math.hypot(first.x - second.x, first.y - second.y) < 1
    ) {
      return second;
    }
  }
  return null;
}

Deno.test({
  name:
    "mobile emulation: auto quality, frame cap, Touch Layout, stick, tap, jump, overrides, text",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      await t.step(
        "auto is low, cap 30; topDown layout; stick moves; tap emits touchTapped",
        async () => {
          await withPhone(browser, YARD_URL, async ({ page }, touch) => {
            const snapshot = await perf(page);
            assertEquals(snapshot.quality, "low");
            assertEquals(snapshot.frameRate.targetFps, 30);
            await waitForTouchControls(page);
            await waitFrames(page, 5);
            const controls = await touchControls(page);
            const a = nearestControl(controls, "button", BUTTON_A, VIEWPORT)!;
            const b = nearestControl(controls, "button", BUTTON_B, VIEWPORT)!;
            assert(a.visible && !a.unbound, "A shows");
            assert(b.visible && !b.unbound, "B shows");
            assert(a !== b, "A and B are two controls");
            const c = controls.filter((control) => control.unbound);
            assert(
              c.length >= 1 && c.every((control) => !control.visible),
              `C hidden while unbound: ${
                JSON.stringify(nearestControl(controls, "button", BUTTON_C, VIEWPORT))
              }`,
            );

            const start = await positionOf(page, "player");
            const from = { x: VIEWPORT.width * 0.25, y: VIEWPORT.height * 0.7 };
            await touch.drag(from, { x: from.x + 60, y: from.y }, { holdMs: 1000 });
            const moved = await positionOf(page, "player");
            assert(Math.hypot(moved.x - start.x, moved.z - start.z) > 0.5, "the stick moves");

            await collectTouchTaps(page);
            await startMainThreadLog(page);
            const target = await settledLookZoneTarget(page);
            assert(target !== null, "an Entity under the look zone");
            await recordPointerEvents(page);
            await touch.tap(target);
            await waitFrames(page, 4);
            const taps = await touchTaps(page);
            if (!taps.some((tap) => tap.entity === target.entity)) {
              assert(
                false,
                `${JSON.stringify({ target, taps })}
pointer events: ${JSON.stringify(await recordedPointerEvents(page))}
${await describeMainThread(page)}`,
              );
            }
            const fps = (await perf(page)).stats.fps;
            console.log(`mobile emulation fps (logged, not asserted): ${fps.toFixed(1)}`);
          });
        },
      );

      await t.step("A jumps", async () => {
        await withPhone(browser, COURSE_URL, async ({ page }, touch) => {
          await waitForTouchControls(page);
          const a = nearestControl(await touchControls(page), "button", BUTTON_A, VIEWPORT)!;
          const before = await positionOf(page, "player");
          await touch.press(a.centre, 250);
          let highest = before.y;
          for (let i = 0; i < 8; i++) {
            await page.waitForTimeout(50);
            highest = Math.max(highest, (await positionOf(page, "player")).y);
          }
          assert(highest - before.y > 0.3, `jumped ${highest - before.y} m`);
        });
      });

      await t.step(
        "an override moves A and persists; mirroring flips the stick; 200 % text",
        async () => {
          await withPhone(browser, YARD_URL, async ({ page }) => {
            await waitForTouchControls(page);
            await page.evaluate(() =>
              // deno-lint-ignore no-window
              window.__toyart!.updateSettings({
                input: {
                  touchLayout: {
                    mirrored: false,
                    scale: 1,
                    opacity: 0.7,
                    controls: { "topDown/buttonA": { x: 0.6, y: 0.5, scale: 1, opacity: 1 } },
                  },
                },
              })
            );
            await waitFrames(page, 4);
            const moved = nearestControl(
              await touchControls(page),
              "button",
              { x: 0.6, y: 0.5 },
              VIEWPORT,
            )!;
            assert(Math.abs(moved.centre.x - 0.6 * VIEWPORT.width) < 20, JSON.stringify(moved));
            await page.reload();
            // deno-lint-ignore no-window
            await page.waitForFunction(() => window.__toyart?.state().ready === true);
            await waitForTouchControls(page);
            await waitFrames(page, 4);
            const reloaded = nearestControl(
              await touchControls(page),
              "button",
              { x: 0.6, y: 0.5 },
              VIEWPORT,
            )!;
            assert(
              Math.abs(reloaded.centre.x - 0.6 * VIEWPORT.width) < 20,
              "persists across a reload",
            );

            await page.evaluate(() =>
              // deno-lint-ignore no-window
              window.__toyart!.updateSettings({ input: { touchLayout: { mirrored: true } } })
            );
            await waitFrames(page, 4);
            // A floating stick shows where a finger lands; mirrored, its region is the right half.
            const sticks = (await touchControls(page)).filter((c) =>
              c.kind === "stick" && c.visible
            );
            for (const stick of sticks) {
              assert(stick.centre.x > VIEWPORT.width / 2, "stick on the right");
            }
            const beforeMirrored = await positionOf(page, "player");
            const right = { x: VIEWPORT.width * 0.75, y: VIEWPORT.height * 0.7 };
            const touch = await TouchDriver.attach(page, page.context());
            await touch.drag(right, { x: right.x - 60, y: right.y }, { holdMs: 1000 });
            const afterMirrored = await positionOf(page, "player");
            assert(
              Math.hypot(afterMirrored.x - beforeMirrored.x, afterMirrored.z - beforeMirrored.z) >
                0.5,
              "the mirrored stick on the right moves the character",
            );

            await page.evaluate(() =>
              // deno-lint-ignore no-window
              window.__toyart!.updateSettings({ accessibility: { textScale: 2 } })
            );
            await page.keyboard.press("Escape");
            await page.waitForFunction(() =>
              // deno-lint-ignore no-window
              window.__toyart!.ui().screens.includes("pause")
            );
            await waitFrames(page, 4);
            assertEquals(await clippedTexts(page), []);
          });
        },
      );
    } finally {
      await browser.close();
    }
  },
});
