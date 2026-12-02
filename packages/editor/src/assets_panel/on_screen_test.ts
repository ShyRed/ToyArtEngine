/**
 * `whenOnScreen`: the callback runs once the element intersects (never while hidden), the cleanup
 * stops watching, and without `IntersectionObserver` it runs at once.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { whenOnScreen } from "./on_screen.ts";

/** A fake `IntersectionObserver` whose entries the test reports. */
class FakeObserver {
  static last: FakeObserver | null = null;
  readonly #callback: (entries: { isIntersecting: boolean }[]) => void;
  observed: unknown[] = [];
  disconnected = false;

  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.#callback = callback;
    FakeObserver.last = this;
  }

  observe(element: unknown): void {
    this.observed.push(element);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  report(isIntersecting: boolean): void {
    this.#callback([{ isIntersecting }]);
  }
}

function withObserver(run: () => void): void {
  const global = globalThis as { IntersectionObserver?: unknown };
  const saved = global.IntersectionObserver;
  global.IntersectionObserver = FakeObserver;
  try {
    run();
  } finally {
    if (saved === undefined) delete global.IntersectionObserver;
    else global.IntersectionObserver = saved;
  }
}

Deno.test("whenOnScreen: runs once the element intersects, not while it is hidden", () => {
  withObserver(() => {
    const element = {} as Element;
    let calls = 0;
    whenOnScreen(element, () => calls++);
    const observer = FakeObserver.last!;
    assertEquals(observer.observed, [element]);
    observer.report(false);
    assertEquals(calls, 0, "a hidden element (collapsed dock) renders nothing");
    observer.report(true);
    assertEquals([calls, observer.disconnected], [1, true]);
  });
});

Deno.test("whenOnScreen: the cleanup stops watching", () => {
  withObserver(() => {
    const stop = whenOnScreen({} as Element, () => {});
    stop();
    assertEquals(FakeObserver.last!.disconnected, true);
  });
});

Deno.test("whenOnScreen: without IntersectionObserver the callback runs at once", () => {
  const global = globalThis as { IntersectionObserver?: unknown };
  const saved = global.IntersectionObserver;
  delete global.IntersectionObserver;
  try {
    let calls = 0;
    whenOnScreen({} as Element, () => calls++);
    assertEquals(calls, 1);
  } finally {
    if (saved !== undefined) global.IntersectionObserver = saved;
  }
});
