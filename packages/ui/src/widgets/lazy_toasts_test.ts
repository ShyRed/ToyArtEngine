/**
 * The lazy `ui.toasts` facade (M22 §2.3): the toast code loads with the first `show`, once; toasts
 * shown meanwhile are counted, can be dismissed or cleared, and are handed over in order; options
 * are checked at the call site; a failed load closes the waiting toasts and is retried.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createTestUi } from "../testing/ui_test_kit.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import { createLazyToasts, type ToastsLoader } from "./lazy_toasts.ts";
import type { ToastHandle, ToastOptions, UiToastsPart } from "./toast_types.ts";

/** A fake toast code that records what it is shown. */
function fakeToasts() {
  const shown: string[] = [];
  let open = 0;
  const create = (): UiToastsPart => ({
    toasts: {
      show(options: ToastOptions): ToastHandle {
        shown.push(options.text ?? options.key ?? "");
        open += 1;
        let resolve!: () => void;
        const closed = new Promise<void>((done) => (resolve = done));
        return {
          dismiss: () => {
            open -= 1;
            resolve();
          },
          closed,
        };
      },
      get count() {
        return open;
      },
      clear: () => void (open = 0),
    },
  });
  return { shown, create };
}

/** A loader the test completes by hand. */
function manualLoader(create: () => UiToastsPart) {
  let loads = 0;
  let finish!: (ok: boolean) => void;
  const loader: ToastsLoader = () => {
    loads += 1;
    return new Promise((resolve, reject) => {
      finish = (ok) => ok ? resolve(() => create()) : reject(new Error("offline"));
    });
  };
  return { loader, loads: () => loads, finish: (ok = true) => finish(ok) };
}

/** The deps the facade itself uses (the fake toast code ignores them). */
function depsOf(_ui: unknown): UiPartDeps {
  return { modules: { track: <T>(loading: Promise<T>) => loading } } as unknown as UiPartDeps;
}

Deno.test("nothing loads before the first show; toasts shown meanwhile are handed over in order", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const fake = fakeToasts();
    const manual = manualLoader(fake.create);
    const part = createLazyToasts(depsOf(ui), manual.loader);
    assertEquals(manual.loads(), 0);
    part.toasts.show({ text: "one" });
    const two = part.toasts.show({ text: "two" });
    part.toasts.show({ text: "three" });
    assertEquals([manual.loads(), part.toasts.count], [1, 3]);
    two.dismiss();
    await two.closed;
    assertEquals(part.toasts.count, 2);
    manual.finish();
    await Promise.resolve();
    await Promise.resolve();
    assertEquals(fake.shown, ["one", "three"]);
    part.toasts.show({ text: "four" });
    assertEquals([fake.shown.at(-1), manual.loads(), part.toasts.count], ["four", 1, 3]);
  } finally {
    game.stop();
  }
});

Deno.test("options are checked at the call site (TAE9405) before the code loads", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const manual = manualLoader(fakeToasts().create);
    const part = createLazyToasts(depsOf(ui), manual.loader);
    assertThrows(() => part.toasts.show({}), Error, "TAE9405");
    assertEquals(manual.loads(), 0);
  } finally {
    game.stop();
  }
});

Deno.test("clear before the load resolves every waiting toast", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const part = createLazyToasts(depsOf(ui), manualLoader(fakeToasts().create).loader);
    const handles = [part.toasts.show({ text: "a" }), part.toasts.show({ text: "b" })];
    part.toasts.clear();
    await Promise.all(handles.map((handle) => handle.closed));
    assertEquals(part.toasts.count, 0);
  } finally {
    game.stop();
  }
});

Deno.test("a failed load warns, closes the waiting toasts, and the next show retries", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const manual = manualLoader(fakeToasts().create);
    const part = createLazyToasts(depsOf(ui), manual.loader);
    const first = part.toasts.show({ text: "a" });
    const logs = captureLogs();
    manual.finish(false);
    await first.closed;
    await Promise.resolve();
    logs.dispose();
    assertEquals(logs.records.length, 1);
    assertEquals(part.toasts.count, 0);
    part.toasts.show({ text: "b" });
    assertEquals(manual.loads(), 2);
  } finally {
    game.stop();
  }
});

Deno.test("ui.toasts loads the real code through ui-modules", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const { uiRuntimeInternal } = await import("../ui_runtime.ts");
    const queue = uiRuntimeInternal(ui).modulesQueue;
    await queue.whenIdle();
    ui.toasts.show({ text: "Saved" });
    assertEquals([queue.pending(), ui.toasts.count], [1, 1]);
    await queue.whenIdle();
    assertEquals(ui.toasts.count, 1);
  } finally {
    game.stop();
  }
});
