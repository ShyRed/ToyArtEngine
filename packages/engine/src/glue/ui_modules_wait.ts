/**
 * The bounded wait for the on-demand ui modules before a browser Game's first Frame (M22 §2.3):
 * the Work Queue `ui-modules` (the German engine table, the Pseudo-locale, area style sheets, the
 * lazy toasts and speech) has its chance to finish so Frame 1 shows their texts and styles, but a
 * stalled chunk fetch never holds the first playable Frame for longer than
 * {@link UI_MODULES_WAIT_S}. Every module is optional (strings fall back to English, a widget's
 * area sheet applies when it arrives), and a late module re-localizes or restyles in place.
 *
 * Internal module: the browser Game handle awaits {@link waitForUiModules} right after the fonts.
 *
 * @module
 */

import { getLogger, type WorkQueue } from "@toyart/core";

/** TUNED (M22 §2.3): the longest wait for the ui modules before Frame 1, seconds (as the fonts). */
export const UI_MODULES_WAIT_S = 3;

const engineLog = getLogger("engine");

/**
 * Resolves when `queue` is idle, or after `waitS` seconds, whichever is first; true when it was
 * idle in time. On expiry it logs once at `info` and Frame 1 goes ahead.
 */
export function waitForUiModules(
  queue: Pick<WorkQueue, "pending" | "whenIdle">,
  waitS: number = UI_MODULES_WAIT_S,
): Promise<boolean> {
  if (queue.pending() === 0) return Promise.resolve(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), waitS * 1000);
  });
  const idle = queue.whenIdle().then(() => true);
  return Promise.race([idle, timeout]).then((inTime) => {
    clearTimeout(timer);
    if (!inTime) {
      engineLog.info(
        `${queue.pending()} ui module(s) still loading after ${waitS} s: the first Frame starts without them.`,
      );
    }
    return inTime;
  });
}
