/**
 * The default Screens v2 by one device at a time (UI-22, M22 contract §13.4, §21.1): the title
 * and settings Screens are operable by keyboard only, by gamepad only (the scripted pad of
 * `gamepad_stub.ts`) and by touch only, and focus never leaves the top Screen. In the `ui` shard
 * (full tier). Waits are worked Frames (`tap`, `waitFrames`, which asks for each Frame through
 * `__toyart.state()`), never sleeps or animation frames.
 *
 * - Keyboard: ArrowDown reaches Settings, Enter opens it, Tab never takes focus out of the
 *   settings Screen, Escape returns to the title with Settings focused again; the Overlay says
 *   `data-toy-input="keyboard"` and the focused control shows the ring.
 * - Gamepad: the D-pad reaches Settings, South opens it and its default control shows the ring at
 *   once (`data-toy-input="gamepad"`), the D-pad walks the tabs without leaving the Screen, East
 *   returns to the title with Settings focused again.
 * - Touch: on a touch device (coarse pointer) a tap opens Settings, a tap on a tab selects it, a tap
 *   on a stepper arrow changes its value; every control of the top Screen is at least
 *   {@link MIN_TOUCH_TARGET_PX} square and the Overlay says `data-toy-input="touch"`.
 *
 * The title Screen is opened through `__toyart.ui.openScreen("title")` (the sandbox installs no
 * main menu of its own).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { installGamepadStub, PAD_BUTTON } from "./gamepad_stub.ts";
import { launchDomBrowser } from "./sandbox_page.ts";
import { waitFrames } from "./perf_page.ts";
import { openUiPage, tap, uiState, waitForScreens } from "./ui_page.ts";

/** The sandbox with its UI Plugin, paused at the hello Level (no Tick moves anything). */
const QUERY = "level=hello&quality=low&renderer=webgl2&automation=1&paused=1&ui=1";

const TITLE = "engine.menu.main";
const SETTINGS = "engine.menu.settings";

/** The smallest touch target (`--toy-touch-min` is 48 px; I12 allows 44). */
const MIN_TOUCH_TARGET_PX = 44;

/** Standard-mapping D-pad buttons. */
const PAD_DPAD = { up: 12, down: 13, left: 14, right: 15 } as const;

/** Opens the title Screen and waits until it is the only Screen. */
async function openTitle(page: Page): Promise<void> {
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.ui.openScreen("title"));
  await waitForScreens(page, [TITLE]);
  await waitFrames(page, 4);
}

/** The focused control is inside the top Screen. */
async function assertFocusInTop(page: Page, step: string): Promise<void> {
  const state = await uiState(page);
  const top = state.screens.at(-1) ?? null;
  assertEquals(
    state.focused?.screen ?? null,
    top,
    `${step}: focus ${JSON.stringify(state.focused)}`,
  );
}

/** The Overlay's `data-toy-input`. */
function inputDevice(page: Page): Promise<string | null> {
  return page.locator("[data-toyart-overlay]").first().getAttribute("data-toy-input");
}

/** Whether the focused element draws the focus ring (a visible outline). */
function focusRingShown(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) return false;
    const style = getComputedStyle(active);
    return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
  });
}

/**
 * Presses and releases a pad button the way a Player does, two worked Frames each.
 *
 * A pad change is no activity for the Frame Rate Cap: under the title's still backdrop
 * (`holdStill`) a Frame is worked only on demand, and the pad is read only inside a worked Frame,
 * which sees a press only as a change from the previous poll. So each change is followed by a
 * `__toyart.state()` call in the same evaluate (an automation call asks for a Frame) and by
 * {@link waitFrames}, which keeps asking until the Frames were worked: the press is polled before
 * the release, and the release before the next step.
 */
async function padTap(page: Page, button: number): Promise<void> {
  await page.evaluate((index) => {
    // deno-lint-ignore no-window
    window.__pad!.press(index);
    // deno-lint-ignore no-window
    window.__toyart!.state();
  }, button);
  await waitFrames(page, 2);
  await page.evaluate((index) => {
    // deno-lint-ignore no-window
    window.__pad!.release(index);
    // deno-lint-ignore no-window
    window.__toyart!.state();
  }, button);
  await waitFrames(page, 2);
}

/** Moves focus with `move` until the focused control's key is `key` (at most `limit` moves). */
async function focusKey(page: Page, key: string, move: () => Promise<void>, limit = 6) {
  for (let i = 0; i < limit; i++) {
    if ((await uiState(page)).focused?.key === key) return;
    await move();
  }
  assertEquals((await uiState(page)).focused?.key, key, `focus did not reach ${key}`);
}

Deno.test({
  name: "UI-22: the default Screens are operable by keyboard only; focus stays in the top Screen",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchDomBrowser();
    try {
      const { page, consoleErrors, close } = await openUiPage(browser, { query: QUERY });
      try {
        await openTitle(page);
        await focusKey(page, "engine.menu.settings", () => tap(page, "ArrowDown"));
        await tap(page, "Enter");
        await waitForScreens(page, [TITLE, SETTINGS]);
        await waitFrames(page, 4);
        await assertFocusInTop(page, "settings opened");
        for (let i = 0; i < 12; i++) {
          await tap(page, "Tab");
          await assertFocusInTop(page, `Tab ${i + 1}`);
        }
        assertEquals(await inputDevice(page), "keyboard");
        assert(await focusRingShown(page), "the keyboard shows the focus ring");
        await tap(page, "Escape");
        await waitForScreens(page, [TITLE]);
        await waitFrames(page, 4);
        assertEquals((await uiState(page)).focused?.key, "engine.menu.settings");
        assertEquals(consoleErrors, []);
      } finally {
        await close();
      }
    } finally {
      await browser.close();
    }
  },
});

Deno.test({
  name: "UI-22: the default Screens are operable by gamepad only; the gamepad shows the ring",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchDomBrowser();
    try {
      const { page, consoleErrors, close } = await openUiPage(browser, {
        query: QUERY,
        beforeGoto: (page) => installGamepadStub(page),
      });
      try {
        await openTitle(page);
        await focusKey(page, "engine.menu.settings", () => padTap(page, PAD_DPAD.down));
        await padTap(page, PAD_BUTTON.south);
        await waitForScreens(page, [TITLE, SETTINGS]);
        await waitFrames(page, 4);
        assertEquals(await inputDevice(page), "gamepad");
        await assertFocusInTop(page, "settings opened by pad");
        assert(await focusRingShown(page), "a Screen opened by gamepad shows the ring at once");
        for (const button of [PAD_DPAD.right, PAD_DPAD.down, PAD_DPAD.down, PAD_DPAD.up]) {
          await padTap(page, button);
          await assertFocusInTop(page, `D-pad ${button}`);
        }
        await padTap(page, PAD_BUTTON.east);
        await padTap(page, PAD_BUTTON.east);
        await waitForScreens(page, [TITLE]);
        await waitFrames(page, 4);
        assertEquals((await uiState(page)).focused?.key, "engine.menu.settings");
        assertEquals(consoleErrors, []);
      } finally {
        await close();
      }
    } finally {
      await browser.close();
    }
  },
});

Deno.test({
  name: "UI-22: the default Screens are operable by touch only, with large targets",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchDomBrowser();
    try {
      const { page, consoleErrors, close } = await openUiPage(browser, {
        query: QUERY,
        context: {
          viewport: { width: 844, height: 390 },
          isMobile: true,
          hasTouch: true,
        },
      });
      try {
        await openTitle(page);
        await page.locator(`[data-toy-screen="${TITLE}"] [data-toy-action="settings"]`).tap();
        await waitForScreens(page, [TITLE, SETTINGS]);
        await waitFrames(page, 4);
        assertEquals(await inputDevice(page), "touch");
        const settings = page.locator(`[data-toy-screen="${SETTINGS}"]`);
        const tabs = settings.locator('[role="tab"]');
        const second = tabs.nth(1);
        await second.tap();
        await waitFrames(page, 4);
        assertEquals(await second.getAttribute("aria-selected"), "true");
        await tabs.first().tap();
        await waitFrames(page, 4);
        const stepper = settings.locator('[role="tabpanel"] .toy-stepper').first();
        const value = () => stepper.locator(".toy-stepper__control").getAttribute("aria-valuenow");
        const before = await value();
        await stepper.locator(".toy-stepper__next").tap();
        await waitFrames(page, 4);
        assert((await value()) !== before, `a tap on the stepper arrow changes ${before}`);
        await assertFocusInTop(page, "after the taps");
        const small = await settings.evaluate((root, min) => {
          const controls = root.querySelectorAll<HTMLElement>(
            "button, [role='tab'], [role='slider'], input, select",
          );
          return [...controls].filter((control) => {
            const box = control.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) return false; // hidden
            return Math.min(box.width, box.height) < min;
          }).map((control) =>
            `${control.tagName.toLowerCase()}.${[...control.classList].join(".")} ` +
            `${Math.round(control.getBoundingClientRect().width)}×${
              Math.round(control.getBoundingClientRect().height)
            }`
          );
        }, MIN_TOUCH_TARGET_PX);
        assertEquals(small, [], "touch targets smaller than the minimum");
        assertEquals(consoleErrors, []);
      } finally {
        await close();
      }
    } finally {
      await browser.close();
    }
  },
});
