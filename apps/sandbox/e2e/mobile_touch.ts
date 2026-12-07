/**
 * Touch helpers of `mobile.e2e.ts` (M18 contract §12, §17): drive real touch input through CDP
 * (`Input.dispatchTouchEvent`, so the page sees `pointerType: "touch"` pointer events), find a
 * Touch Control's element by where its layout puts it, and collect `touchTapped` events in the
 * page. Not a test file (no `_test`/`.e2e` suffix).
 *
 * Touch Controls are found by position, not by an attribute: a button is the
 * `.toy-touch-button` whose centre is nearest to its layout position (§12.2 fractions of the
 * viewport), which also checks the layout itself.
 *
 * @module
 */

import type { BrowserContext, CDPSession, Page } from "playwright";

/** A point in CSS pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Touch input through one CDP session. */
export class TouchDriver {
  private constructor(private readonly cdp: CDPSession, private readonly page: Page) {}

  /** A driver for `page`. */
  static async attach(page: Page, context: BrowserContext): Promise<TouchDriver> {
    return new TouchDriver(await context.newCDPSession(page), page);
  }

  private async send(
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    points: readonly Point[],
  ): Promise<void> {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
    });
  }

  /** Touch at `from`, move to `to` in `steps`, hold `holdMs`, release. */
  async drag(from: Point, to: Point, options: { steps?: number; holdMs?: number } = {}) {
    const steps = options.steps ?? 8;
    await this.send("touchStart", [from]);
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      await this.send("touchMove", [{
        x: from.x + (to.x - from.x) * f,
        y: from.y + (to.y - from.y) * f,
      }]);
      await this.page.waitForTimeout(16);
    }
    await this.page.waitForTimeout(options.holdMs ?? 0);
    await this.send("touchEnd", []);
  }

  /** A short tap (start and end within 60 ms, no travel). */
  async tap(at: Point): Promise<void> {
    await this.send("touchStart", [at]);
    await this.page.waitForTimeout(60);
    await this.send("touchEnd", []);
  }

  /** Press and hold at `at` for `ms`. */
  async press(at: Point, ms: number): Promise<void> {
    await this.send("touchStart", [at]);
    await this.page.waitForTimeout(ms);
    await this.send("touchEnd", []);
  }
}

/** One rendered Touch Control. */
export interface TouchControlBox {
  readonly kind: "button" | "stick";
  readonly centre: Point;
  readonly visible: boolean;
  readonly unbound: boolean;
}

/** Every `.toy-touch-button` and `.toy-touch-stick` with its centre and visibility. */
export function touchControls(page: Page): Promise<TouchControlBox[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".toy-touch-button, .toy-touch-stick")].map(
      (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          kind: element.classList.contains("toy-touch-stick")
            ? "stick" as const
            : "button" as const,
          centre: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
          visible: rect.width > 0 && style.display !== "none" && style.visibility !== "hidden",
          unbound: element.hasAttribute("data-toy-unbound"),
        };
      },
    )
  );
}

/** The control of `kind` whose centre is nearest to the viewport fraction `(fx, fy)`. */
export function nearestControl(
  controls: readonly TouchControlBox[],
  kind: TouchControlBox["kind"],
  fraction: Point,
  viewport: { readonly width: number; readonly height: number },
): TouchControlBox | undefined {
  const target = { x: fraction.x * viewport.width, y: fraction.y * viewport.height };
  let best: TouchControlBox | undefined;
  let bestDistance = Infinity;
  for (const control of controls) {
    if (control.kind !== kind) continue;
    const distance = Math.hypot(control.centre.x - target.x, control.centre.y - target.y);
    if (distance < bestDistance) [best, bestDistance] = [control, distance];
  }
  return best;
}

/** Starts collecting `touchTapped` events into `window.__touchTaps` (once per page). */
export async function collectTouchTaps(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Reader = { read(): readonly { entity: number | null }[] };
    const game = (globalThis as unknown as {
      game: { events: { reader(name: string): Reader } };
    }).game;
    const taps: { entity: number | null }[] = [];
    Object.assign(globalThis, { __touchTaps: taps });
    const reader = game.events.reader("touchTapped");
    const poll = () => {
      for (const tap of reader.read()) taps.push({ entity: tap.entity });
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}

/** The `touchTapped` events collected so far. */
export function touchTaps(page: Page): Promise<{ entity: number | null }[]> {
  return page.evaluate(() =>
    (globalThis as unknown as { __touchTaps: { entity: number | null }[] }).__touchTaps
  );
}
