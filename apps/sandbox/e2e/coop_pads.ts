/**
 * Two scripted gamepads for the M20 co-op e2e test (contract §13.2): {@link installTwoPads} defines
 * `navigator.getGamepads` before any page script runs, returning two connected standard-mapping
 * pads at indices 0 and 1, and `window.__pads` to press buttons, move the left stick and unplug or
 * replug a pad. A pad that is unplugged reads as `null` in `getGamepads()`, as browsers report it.
 * The engine's poller reads them like real pads. Not a test file.
 *
 * @module
 */

import type { Page } from "playwright";

/** What the stub adds to `window`. */
export interface TwoPadControls {
  press(pad: number, button: number): void;
  release(pad: number, button: number): void;
  /** Sets the left stick (x right, y down as the Gamepad API reports it). */
  stick(pad: number, x: number, y: number): void;
  /** Plugs a pad in (true) or out (false). */
  connect(pad: number, connected: boolean): void;
}

/** Standard-mapping index of the bottom face button. */
export const SOUTH = 0;

/** Installs the two pads for every page load of `page` (call before `goto`). */
export async function installTwoPads(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const makePad = (index: number) => {
      const buttons = Array.from(
        { length: 17 },
        () => ({ pressed: false, touched: false, value: 0 }),
      );
      return {
        id: `Scripted gamepad ${index} (standard mapping)`,
        index,
        connected: true,
        mapping: "standard",
        timestamp: 0,
        buttons,
        axes: [0, 0, 0, 0],
        vibrationActuator: null,
      };
    };
    const pads = [makePad(0), makePad(1)];
    const touch = (pad: number) => {
      pads[pad].timestamp += 1;
    };
    Object.defineProperty(Navigator.prototype, "getGamepads", {
      configurable: true,
      value: () => [...pads.map((pad) => (pad.connected ? pad : null)), null, null],
    });
    const controls: TwoPadControls = {
      press(pad, button) {
        pads[pad].buttons[button] = { pressed: true, touched: true, value: 1 };
        touch(pad);
      },
      release(pad, button) {
        pads[pad].buttons[button] = { pressed: false, touched: false, value: 0 };
        touch(pad);
      },
      stick(pad, x, y) {
        pads[pad].axes[0] = x;
        pads[pad].axes[1] = y;
        touch(pad);
      },
      connect(pad, connected) {
        pads[pad].connected = connected;
        touch(pad);
      },
    };
    (globalThis as unknown as { __pads: TwoPadControls }).__pads = controls;
  });
}

/** Calls one `window.__pads` control in the page. */
export function pads<K extends keyof TwoPadControls>(
  page: Page,
  control: K,
  ...args: Parameters<TwoPadControls[K]>
): Promise<void> {
  return page.evaluate(
    ([name, values]) => {
      const target = (globalThis as unknown as { __pads: TwoPadControls }).__pads;
      (target[name] as (...a: unknown[]) => void)(...values);
    },
    [control, args] as const,
  );
}
