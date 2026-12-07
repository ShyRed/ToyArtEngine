/**
 * The device loss watcher (M18 contract §9.1, §9.4): a lost WebGL2 context is reported once with a
 * TAE2006 warning, three's own callback no longer logs a console error (it only stops three's
 * drawing), a simulated loss loses and restores the context, and `stop()` restores three's callback.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { WebGPURenderer } from "../three_types.ts";
import { SIMULATED_RESTORE_MS, watchDeviceLoss } from "./device_loss_watcher.ts";

/** A canvas that records listeners and can dispatch to them. */
function fakeCanvas() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  return {
    addEventListener(type: string, listener: (event: Event) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: string) {
      const event = { preventDefault() {} } as unknown as Event;
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
    },
  };
}

/** A three renderer on the WebGL2 backend with a `WEBGL_lose_context` extension. */
function fakeRenderer(canvas: ReturnType<typeof fakeCanvas>) {
  const threeErrors: unknown[] = [];
  const renderer = {
    _isDeviceLost: false,
    onDeviceLost: (info: unknown) => void threeErrors.push(info),
    backend: {
      gl: {
        getExtension: () => ({
          loseContext: () => canvas.dispatch("webglcontextlost"),
          restoreContext: () => canvas.dispatch("webglcontextrestored"),
        }),
      },
    },
  };
  return { renderer, threeErrors };
}

Deno.test("a lost context is reported once as TAE2006; three's callback logs nothing", async () => {
  const canvas = fakeCanvas();
  const { renderer, threeErrors } = fakeRenderer(canvas);
  const losses: { reason: string; simulated: boolean; restored: Promise<void> | null }[] = [];
  const logs = captureLogs();
  const watcher = watchDeviceLoss(
    renderer as unknown as WebGPURenderer,
    canvas as unknown as HTMLCanvasElement,
    "webgl2",
    (reason, simulated, restored) => void losses.push({ reason, simulated, restored }),
  );
  try {
    renderer.onDeviceLost({ api: "WebGL", message: "Unknown reason" });
    assertEquals(threeErrors, [], "three's default console error is replaced");
    assertEquals(renderer._isDeviceLost, true, "three still stops drawing");

    assert(watcher.simulate());
    assertEquals(losses.length, 1);
    assertEquals(losses[0].reason, "webglcontextlost");
    assertEquals(losses[0].simulated, true);
    canvas.dispatch("webglcontextlost"); // a second event is not a second loss
    assertEquals(losses.length, 1);
    await new Promise((resolve) => setTimeout(resolve, SIMULATED_RESTORE_MS + 20));
    await losses[0].restored;
    assertEquals(logs.records.map((record) => [record.level, record.code]), [["warn", "TAE2006"]]);
  } finally {
    logs.dispose();
    watcher.stop();
  }
  renderer.onDeviceLost({});
  assertEquals(threeErrors.length, 1, "stop() gives three its own callback back");
});
