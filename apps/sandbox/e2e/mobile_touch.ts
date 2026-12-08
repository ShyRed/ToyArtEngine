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

  /**
   * Dispatches one touch event. `timestamp` (seconds since the epoch) is when the event happened;
   * without it the page stamps the event when it gets to it, which on a busy software-rendered
   * main thread can be hundreds of milliseconds after it was sent.
   */
  private async send(
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    points: readonly Point[],
    timestamp?: number,
  ): Promise<void> {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
      ...(timestamp === undefined ? {} : { timestamp }),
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

  /** A short tap: start and end stamped 60 ms apart, no travel. */
  async tap(at: Point): Promise<void> {
    const start = Date.now() / 1000;
    await this.send("touchStart", [at], start);
    await this.page.waitForTimeout(60);
    await this.send("touchEnd", [], start + 0.06);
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

/** One collected `touchTapped` event: the canvas point (CSS px) and the picked Entity. */
export interface TouchTap {
  readonly x: number;
  readonly y: number;
  readonly entity: number | null;
}

/** Starts collecting `touchTapped` events into `window.__touchTaps` (once per page). */
export async function collectTouchTaps(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Reader = { read(): readonly TouchTap[] };
    const game = (globalThis as unknown as {
      game: { events: { reader(name: string): Reader } };
    }).game;
    const taps: TouchTap[] = [];
    Object.assign(globalThis, { __touchTaps: taps });
    const reader = game.events.reader("touchTapped");
    const poll = () => {
      for (const tap of reader.read()) taps.push({ x: tap.x, y: tap.y, entity: tap.entity });
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}

/** The `touchTapped` events collected so far. */
export function touchTaps(page: Page): Promise<TouchTap[]> {
  return page.evaluate(() => (globalThis as unknown as { __touchTaps: TouchTap[] }).__touchTaps);
}

/** One pointer event as {@link recordPointerEvents} keeps it. */
export interface RecordedPointerEvent {
  readonly type: string;
  readonly pointerType: string;
  readonly pointerId: number;
  /** `event.timeStamp` and `performance.now()` when the page handled it, ms. */
  readonly timeStamp: number;
  readonly handledAt: number;
  /** The element the event went to and the one under its point. */
  readonly target: string;
  readonly x: number;
  readonly y: number;
}

/**
 * Starts recording the page's pointer events (window, capture phase) into
 * `window.__pointerEvents`, so a missed tap can say what the page received.
 */
export async function recordPointerEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const events: RecordedPointerEvent[] = [];
    Object.assign(globalThis, { __pointerEvents: events });
    // Tag, class and the nearest Overlay marker (`data-toy-*` / `data-sandbox-*`), so an element
    // that takes the touch instead of the canvas is named.
    const describe = (element: Element | null) => {
      if (element === null) return "none";
      const marked = element.closest("[data-toy-text], [data-sandbox-prompt], [data-toy-layer]");
      const marker = marked === null
        ? ""
        : ` in ${
          [...marked.attributes].filter((a) => a.name.startsWith("data-"))
            .map((a) => `${a.name}=${a.value}`).join(" ")
        }`;
      return `${element.tagName.toLowerCase()}.${element.className}${marker}`;
    };
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
      addEventListener(type, (event) => {
        const pointer = event as PointerEvent;
        events.push({
          type,
          pointerType: pointer.pointerType,
          pointerId: pointer.pointerId,
          timeStamp: Math.round(pointer.timeStamp),
          handledAt: Math.round(performance.now()),
          target: describe(pointer.target as Element | null),
          x: pointer.clientX,
          y: pointer.clientY,
        });
      }, { capture: true, passive: true });
    }
  });
}

/** The pointer events recorded since {@link recordPointerEvents}. */
export function recordedPointerEvents(page: Page): Promise<RecordedPointerEvent[]> {
  return page.evaluate(() =>
    (globalThis as unknown as { __pointerEvents?: RecordedPointerEvent[] }).__pointerEvents ?? []
  );
}
