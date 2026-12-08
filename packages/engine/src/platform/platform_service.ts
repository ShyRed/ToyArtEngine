/**
 * Platform services (CORE-17; M18 contract §6): `game.platform`, the Capability Report, the
 * display rate, fullscreen, orientation lock and the auto-pause switch.
 *
 * This is the eager facade. Its Capability Report is filled synchronously from the browser
 * (headless Games: everything false, null or 0); a browser Game's start() completes `webgpu`,
 * `webgl2`, `backend` and `timestampQuery` (`capabilities.ts`) before the first Frame, and the
 * Frame loop estimates the display rate (60 until known). Fullscreen (`fullscreen.ts`),
 * orientation (`orientation.ts`), auto-pause (`auto_pause.ts`) and the memory warnings load with
 * the page side (`browser_platform.ts`, behind `import()`, M18 §2.3), which start() attaches;
 * before that (and in headless Games) a fullscreen request or an orientation lock resolves false
 * and logs its code.
 *
 * @module
 */

/** What the device and browser can do, computed once at start (§6). */
export interface PlatformCapabilities {
  /** A WebGPU adapter was obtained. */
  readonly webgpu: boolean;
  readonly webgl2: boolean;
  /** What the renderer actually uses. */
  readonly backend: "webgpu" | "webgl2" | "none";
  readonly timestampQuery: boolean;
  readonly audioWorklet: boolean;
  /** navigator.getGamepads exists. */
  readonly gamepad: boolean;
  /** maxTouchPoints > 0. */
  readonly touch: boolean;
  /** (pointer: coarse). */
  readonly coarsePointer: boolean;
  /** document.fullscreenEnabled. */
  readonly fullscreen: boolean;
  /** screen.orientation.lock exists. */
  readonly orientationLock: boolean;
  readonly deviceMemoryGb: number | null;
  readonly hardwareConcurrency: number;
  /** prefers-reduced-motion: reduce at start. */
  readonly reducedMotion: boolean;
  readonly devicePixelRatio: number;
}

/** `game.platform`. */
export interface PlatformService {
  /** Filled before the first Frame (start() awaits the adapter query). Headless: all false/null. */
  readonly capabilities: PlatformCapabilities;
  /** Display refresh rate estimated from rAF intervals (median of 60 Frames), Hz; 60 until known. */
  readonly displayHz: number;
  readonly fullscreen: {
    readonly active: boolean;
    /** Must run inside a user gesture; false (and TAE9045 warn) when unavailable or refused. */
    request(): Promise<boolean>;
    exit(): Promise<void>;
    toggle(): Promise<boolean>;
  };
  readonly orientation: {
    readonly current: "landscape" | "portrait";
    /** Only in fullscreen on most mobile browsers; false (and TAE9046 info) when refused. */
    lock(orientation: "landscape" | "portrait"): Promise<boolean>;
    unlock(): void;
  };
  /** Hold Ticks while the page is hidden (offline Games only). Default from options. */
  autoPause: boolean;
}

/** `createGame({ platform })` (browser Games). */
export interface PlatformOptions {
  /** Hold Ticks while the page is hidden (offline Games only). Default true. */
  readonly autoPause?: boolean;
  /** Locked on fullscreen entry. Default "any". */
  readonly orientation?: "any" | "landscape" | "portrait";
}

/** The browser globals the Capability Report reads (a test seam; `globalThis` in browsers). */
export interface PlatformEnvironment {
  readonly navigator?: {
    readonly maxTouchPoints?: number;
    readonly hardwareConcurrency?: number;
    readonly deviceMemory?: number;
    readonly getGamepads?: unknown;
  };
  readonly document?: { readonly fullscreenEnabled?: boolean };
  readonly screen?: { readonly orientation?: { readonly lock?: unknown } };
  readonly matchMedia?: (query: string) => { readonly matches: boolean };
  readonly devicePixelRatio?: number;
  readonly AudioWorkletNode?: unknown;
}

/** The Capability Report of a headless Game (no device, no renderer). */
export const HEADLESS_CAPABILITIES: PlatformCapabilities = /* @__PURE__ */ Object.freeze({
  webgpu: false,
  webgl2: false,
  backend: "none",
  timestampQuery: false,
  audioWorklet: false,
  gamepad: false,
  touch: false,
  coarsePointer: false,
  fullscreen: false,
  orientationLock: false,
  deviceMemoryGb: null,
  hardwareConcurrency: 0,
  reducedMotion: false,
  devicePixelRatio: 1,
});

/**
 * The synchronous part of the Capability Report: everything but the renderer's `webgpu`,
 * `webgl2`, `backend` and `timestampQuery` (false / "none" here).
 */
export function detectCapabilities(env: PlatformEnvironment): PlatformCapabilities {
  const navigator = env.navigator ?? {};
  const media = (query: string) => env.matchMedia?.(query).matches === true;
  return {
    ...HEADLESS_CAPABILITIES,
    audioWorklet: typeof env.AudioWorkletNode === "function",
    gamepad: typeof navigator.getGamepads === "function",
    touch: (navigator.maxTouchPoints ?? 0) > 0,
    coarsePointer: media("(pointer: coarse)"),
    fullscreen: env.document?.fullscreenEnabled === true,
    orientationLock: typeof env.screen?.orientation?.lock === "function",
    deviceMemoryGb: typeof navigator.deviceMemory === "number" ? navigator.deviceMemory : null,
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
    reducedMotion: media("(prefers-reduced-motion: reduce)"),
    devicePixelRatio: env.devicePixelRatio ?? 1,
  };
}

/**
 * Internal: `game.platform` of one Game. The browser handle fills the async part of the report
 * (`completeCapabilities`), the display rate (`setDisplayHz`) and the page (`attach`) in start().
 */
export class PlatformServiceState implements PlatformService {
  autoPause: boolean;
  readonly fullscreen: PlatformService["fullscreen"];
  readonly orientation: PlatformService["orientation"];
  #capabilities: PlatformCapabilities;
  #displayHz = 60;
  /** The page side's controls while attached (start() to stop()). */
  #controls: PlatformControls | null = null;
  /** `createGame({ platform: { orientation } })`: locked on fullscreen entry unless "any". */
  orientationOption: "any" | "landscape" | "portrait";

  constructor(capabilities: PlatformCapabilities, options: PlatformOptions) {
    this.#capabilities = capabilities;
    this.autoPause = options.autoPause ?? true;
    this.orientationOption = options.orientation ?? "any";
    const controls = () => this.#controls;
    const notStarted = "the Game has not started";
    this.fullscreen = {
      get active() {
        return controls()?.fullscreen.active ?? false;
      },
      request: () =>
        controls()?.fullscreen.request() ??
          import("./fullscreen.ts").then((page) => page.fullscreenUnavailable(notStarted)),
      exit: () => controls()?.fullscreen.exit() ?? Promise.resolve(),
      toggle: () =>
        controls()?.fullscreen.toggle() ??
          import("./fullscreen.ts").then((page) => page.fullscreenUnavailable(notStarted)),
    };
    this.orientation = {
      get current() {
        return controls()?.orientation.current ?? "landscape";
      },
      lock: (orientation) =>
        controls()?.orientation.lock(orientation) ??
          import("./orientation.ts").then((page) => page.lockRefused(orientation, notStarted)),
      unlock: () => controls()?.orientation.unlock(),
    };
  }

  get capabilities(): PlatformCapabilities {
    return this.#capabilities;
  }

  get displayHz(): number {
    return this.#displayHz;
  }

  /** Replaces the report (start() merges the GPU probe and the renderer's backend). */
  completeCapabilities(capabilities: PlatformCapabilities): void {
    this.#capabilities = Object.freeze(capabilities);
  }

  /** The display rate estimated by the Frame loop, Hz. */
  setDisplayHz(hz: number): void {
    if (Number.isFinite(hz) && hz > 0) this.#displayHz = hz;
  }

  /** The page side's fullscreen and orientation controls (start()); null after stop. */
  attachControls(controls: PlatformControls | null): void {
    this.#controls = controls;
  }
}

/** The fullscreen and orientation controls of the page side (`browser_platform.ts`). */
export interface PlatformControls {
  readonly fullscreen: PlatformService["fullscreen"];
  readonly orientation: PlatformService["orientation"];
}

/** Creates `game.platform`; `env` null for headless Games. */
export function createPlatformService(
  env: PlatformEnvironment | null,
  options: PlatformOptions = {},
): PlatformServiceState {
  return new PlatformServiceState(
    env === null ? HEADLESS_CAPABILITIES : detectCapabilities(env),
    options,
  );
}
