/**
 * The engine's side of the renderer's internal seams (M18 §5.3, §9.2, §13.7): the profiler is
 * handed to render and detached again, a recovery that gave up shows the Reload dialog, which
 * reloads, and `?luminanceGuard=0` stops the guard's readback until detach.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { RendererEngineSeams } from "@toyart/render";
import type { DialogOptions } from "@toyart/ui";
import { attachRenderEngineSeams, RENDER_RECOVERY_FAILED_KEYS } from "./render_engine_seams.ts";

/** Seams that record what the engine set and keep the recovery-failed listener. */
function fakeSeams() {
  const profilers: unknown[] = [];
  const readbacks: boolean[] = [];
  const listeners = new Set<(error: Error) => void>();
  const seams: RendererEngineSeams = {
    setTargetFps: () => {},
    setProfiler: (profiler) => void profilers.push(profiler),
    simulateDeviceLoss: () => Promise.resolve({ restored: true, ms: 0 }),
    onRecoveryFailed(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setLuminanceReadback: (enabled) => void readbacks.push(enabled),
  };
  return { seams, profilers, readbacks, listeners };
}

const profiler = { enabled: false, recordGpuMs: () => {} };

Deno.test("the profiler goes to render on attach and is detached again", () => {
  const { seams, profilers, listeners } = fakeSeams();
  const detach = attachRenderEngineSeams({
    seams,
    profiler,
    ui: { dialog: () => Promise.resolve("reload") },
    reload: () => {},
    luminanceGuard: true,
  });
  assertEquals(profilers, [profiler]);
  assertEquals(listeners.size, 1);
  detach();
  assertEquals(profilers, [profiler, null]);
  assertEquals(listeners.size, 0);
});

Deno.test("a recovery that gave up shows the Reload dialog and reloads the page", async () => {
  const { seams, listeners } = fakeSeams();
  const dialogs: DialogOptions[] = [];
  let reloads = 0;
  attachRenderEngineSeams({
    seams,
    profiler,
    ui: {
      dialog: (options) => {
        dialogs.push(options);
        return Promise.resolve("reload");
      },
    },
    reload: () => void reloads++,
    luminanceGuard: true,
  });
  for (const listener of listeners) listener(new Error("TAE2019"));
  await Promise.resolve();
  await Promise.resolve();
  assertEquals(dialogs.length, 1);
  assertEquals(dialogs[0].titleKey, RENDER_RECOVERY_FAILED_KEYS.title);
  assertEquals(dialogs[0].actions.map((action) => action.id), ["reload"]);
  assertEquals(reloads, 1);
});

Deno.test("renderers without seams attach nothing", () => {
  const detach = attachRenderEngineSeams({
    seams: undefined,
    profiler,
    ui: { dialog: () => Promise.resolve("reload") },
    reload: () => {},
    luminanceGuard: true,
  });
  detach();
});

Deno.test("?luminanceGuard=0 stops the guard's readback until the seams detach", () => {
  const on = fakeSeams();
  attachRenderEngineSeams({
    seams: on.seams,
    profiler,
    ui: { dialog: () => Promise.resolve("reload") },
    reload: () => {},
    luminanceGuard: true,
  });
  assertEquals(on.readbacks, [true], "Players keep the readback");

  const off = fakeSeams();
  const detach = attachRenderEngineSeams({
    seams: off.seams,
    profiler,
    ui: { dialog: () => Promise.resolve("reload") },
    reload: () => {},
    luminanceGuard: false,
  });
  assertEquals(off.readbacks, [false]);
  detach();
  assertEquals(off.readbacks, [false, true], "detach restores the default");
});
