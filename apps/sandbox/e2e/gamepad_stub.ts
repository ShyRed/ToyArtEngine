/**
 * A scripted gamepad for Playwright pages (M05 contract §19.4, exit criteria 2 and 4):
 * {@link installGamepadStub} defines `navigator.getGamepads` before any page script runs, returning
 * one connected standard-mapping pad, and `window.__pad.press(i)`, `release(i)` and `axis(i, v)` to
 * drive it. The engine's poller reads it like a real pad. Not a test file.
 *
 * Button indices follow the standard mapping by position: 0 bottom face button, 1 right face
 * button, 9 Start, 12–15 D-pad.
 *
 * @module
 */

import type { Page } from "playwright";

/** What the stub adds to `window`. */
export interface GamepadStubControls {
  press(index: number): void;
  release(index: number): void;
  axis(index: number, value: number): void;
}

declare global {
  interface Window {
    /** The scripted pad of {@link installGamepadStub} (e2e pages only). */
    __pad?: GamepadStubControls;
  }
}

/** Standard-mapping button indices the e2e tests press. */
export const PAD_BUTTON = { south: 0, east: 1, start: 9 } as const;

/** Installs the stub for every page load of `page` (call before `goto`). */
export async function installGamepadStub(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const buttons = Array.from(
      { length: 17 },
      () => ({ pressed: false, touched: false, value: 0 }),
    );
    const axes = [0, 0, 0, 0];
    let timestamp = 0;
    const pad = {
      id: "Scripted gamepad (standard mapping)",
      index: 0,
      connected: true,
      mapping: "standard",
      get timestamp() {
        return timestamp;
      },
      buttons,
      axes,
      vibrationActuator: null,
    };
    const set = (index: number, pressed: boolean) => {
      buttons[index] = { pressed, touched: pressed, value: pressed ? 1 : 0 };
      timestamp += 1;
    };
    Object.defineProperty(Navigator.prototype, "getGamepads", {
      configurable: true,
      value: () => [pad, null, null, null],
    });
    (globalThis as unknown as { __pad: GamepadStubControls }).__pad = {
      press: (index) => set(index, true),
      release: (index) => set(index, false),
      axis: (index, value) => {
        axes[index] = value;
        timestamp += 1;
      },
    };
  });
}
