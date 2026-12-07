/**
 * Platform services (CORE-17; M18 contract §6) against fake browser globals: the synchronous
 * Capability Report, the GPU probe and the renderer's backend, the display rate, fullscreen
 * (TAE9045) and orientation lock (TAE9046, info level), the orientation tried on fullscreen entry.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { completeCapabilities, type GpuEnvironment, probeGpu } from "./capabilities.ts";
import type { FullscreenDom } from "./fullscreen.ts";
import { createPlatformControls } from "./browser_platform.ts";
import {
  createPlatformService,
  detectCapabilities,
  HEADLESS_CAPABILITIES,
  type PlatformEnvironment,
} from "./platform_service.ts";

/** Attaches the page side's controls over `page` (what start() does). */
function attachPage(service: ReturnType<typeof createPlatformService>, page: FullscreenDom): void {
  service.attachControls(createPlatformControls(page, () => service.orientationOption));
}

const phone: PlatformEnvironment = {
  navigator: { maxTouchPoints: 5, hardwareConcurrency: 8, deviceMemory: 4, getGamepads: () => [] },
  document: { fullscreenEnabled: true },
  screen: { orientation: { lock: () => Promise.resolve() } },
  matchMedia: (query) => ({ matches: query === "(pointer: coarse)" }),
  devicePixelRatio: 3,
  AudioWorkletNode: class {},
};

Deno.test("detectCapabilities reads the page; headless Games report nothing", () => {
  assertEquals(detectCapabilities(phone), {
    ...HEADLESS_CAPABILITIES,
    audioWorklet: true,
    gamepad: true,
    touch: true,
    coarsePointer: true,
    fullscreen: true,
    orientationLock: true,
    deviceMemoryGb: 4,
    hardwareConcurrency: 8,
    reducedMotion: false,
    devicePixelRatio: 3,
  });
  assertEquals(detectCapabilities({}).deviceMemoryGb, null);
  assertEquals(createPlatformService(null).capabilities, HEADLESS_CAPABILITIES);
});

/** A GPU environment whose adapter offers `features`. */
function gpuEnv(features: string[] | null, webgl2 = true): GpuEnvironment {
  return {
    navigator: {
      gpu: {
        requestAdapter: () =>
          Promise.resolve(features === null ? null : { features: new Set(features) }),
      },
    },
    ...(webgl2 ? { WebGL2RenderingContext: class {} } : {}),
  };
}

Deno.test("probeGpu: an adapter with or without timestamp-query, none, a rejection, a timeout", async () => {
  assertEquals(await probeGpu(gpuEnv(["timestamp-query"])), {
    webgpu: true,
    timestampQuery: true,
  });
  assertEquals(await probeGpu(gpuEnv([])), { webgpu: true, timestampQuery: false });
  const none = { webgpu: false, timestampQuery: false };
  assertEquals(await probeGpu(gpuEnv(null)), none);
  assertEquals(await probeGpu({}), none);
  const failing = { navigator: { gpu: { requestAdapter: () => Promise.reject(new Error("x")) } } };
  assertEquals(await probeGpu(failing), none);
  const hanging = { navigator: { gpu: { requestAdapter: () => new Promise<null>(() => {}) } } };
  assertEquals(await probeGpu(hanging, 5), none);
});

Deno.test("completeCapabilities: the backend decides timestampQuery; webgl2 from the API", () => {
  const base = detectCapabilities(phone);
  const gpu = { webgpu: true, timestampQuery: true };
  const onWebGpu = completeCapabilities(base, gpu, "webgpu", gpuEnv([]));
  assertEquals(
    [onWebGpu.backend, onWebGpu.webgpu, onWebGpu.webgl2, onWebGpu.timestampQuery],
    ["webgpu", true, true, true],
  );
  const onWebGl = completeCapabilities(base, gpu, "webgl2", gpuEnv([], false));
  assertEquals(
    [onWebGl.backend, onWebGl.webgpu, onWebGl.webgl2, onWebGl.timestampQuery],
    ["webgl2", true, true, false],
  );
  const service = createPlatformService(phone);
  service.completeCapabilities(onWebGl);
  assertEquals(service.capabilities.backend, "webgl2");
});

Deno.test("displayHz is 60 until the Frame loop reports a rate; invalid rates are ignored", () => {
  const service = createPlatformService(phone);
  assertEquals(service.displayHz, 60);
  service.setDisplayHz(120);
  service.setDisplayHz(Number.NaN);
  service.setDisplayHz(0);
  assertEquals(service.displayHz, 120);
});

/** A fake page; `refuse` makes requestFullscreen or lock reject. */
function fakePage(options: { refuseFullscreen?: boolean; refuseLock?: boolean } = {}) {
  const calls: string[] = [];
  const document = {
    fullscreenEnabled: true,
    fullscreenElement: null as unknown,
    exitFullscreen() {
      calls.push("exit");
      document.fullscreenElement = null;
      return Promise.resolve();
    },
  };
  const element = {
    requestFullscreen() {
      calls.push("request");
      if (options.refuseFullscreen) return Promise.reject(new Error("no user gesture"));
      document.fullscreenElement = element;
      return Promise.resolve();
    },
  };
  const page: FullscreenDom = {
    document,
    element,
    screen: {
      orientation: {
        type: "portrait-primary",
        lock(orientation) {
          calls.push(`lock ${orientation}`);
          return options.refuseLock
            ? Promise.reject(new Error("not in fullscreen"))
            : Promise.resolve();
        },
        unlock: () => void calls.push("unlock"),
      },
    },
  };
  return { page, calls, document };
}

Deno.test("fullscreen: request, toggle and exit; the orientation option locks on entry", async () => {
  const service = createPlatformService(phone, { orientation: "landscape" });
  const { page, calls } = fakePage();
  attachPage(service, page);
  assertEquals(service.fullscreen.active, false);
  assertEquals(await service.fullscreen.request(), true);
  assertEquals(service.fullscreen.active, true);
  assertEquals(await service.fullscreen.toggle(), false);
  assertEquals(service.fullscreen.active, false);
  assertEquals(calls, ["request", "lock landscape", "exit"]);
  assertEquals(service.orientation.current, "portrait");
});

Deno.test("fullscreen: refused or unavailable resolves false with TAE9045", async () => {
  const logs = captureLogs();
  try {
    const service = createPlatformService(phone);
    assertEquals(await service.fullscreen.request(), false, "not started");
    attachPage(service, fakePage({ refuseFullscreen: true }).page);
    assertEquals(await service.fullscreen.request(), false, "refused");
    const disabled = fakePage();
    disabled.document.fullscreenEnabled = false;
    attachPage(service, disabled.page);
    assertEquals(await service.fullscreen.request(), false, "disabled");
    assertEquals(logs.records.map((record) => [record.level, record.code]), [
      ["warn", "TAE9045"],
      ["warn", "TAE9045"],
      ["warn", "TAE9045"],
    ]);
  } finally {
    logs.dispose();
  }
});

Deno.test("orientation: a refused lock resolves false with TAE9046 at info level", async () => {
  const logs = captureLogs();
  try {
    const service = createPlatformService(phone);
    const { page, calls } = fakePage({ refuseLock: true });
    attachPage(service, page);
    assertEquals(await service.orientation.lock("landscape"), false);
    service.orientation.unlock();
    assertEquals(calls, ["lock landscape", "unlock"]);
    assertEquals(logs.records.length, 1);
    assertEquals(logs.records[0].level, "info");
    assertEquals((logs.records[0].data as { code: string }).code, "TAE9046");
    attachPage(service, fakePage().page);
    assertEquals(await service.orientation.lock("portrait"), true);
  } finally {
    logs.dispose();
  }
});

Deno.test("orientation.current falls back to the window size without screen.orientation", () => {
  const service = createPlatformService(phone);
  assertEquals(service.orientation.current, "landscape", "before start");
  const { page } = fakePage();
  attachPage(service, { ...page, screen: {}, innerWidth: 390, innerHeight: 844 });
  assertEquals(service.orientation.current, "portrait");
});
