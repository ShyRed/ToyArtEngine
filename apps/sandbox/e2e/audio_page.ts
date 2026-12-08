/**
 * Shared helpers of the M14 audio e2e tests (`audio.e2e.ts`, `audio_heap.e2e.ts`; contract §19.1,
 * §19.3) and the M15 music e2e test (`music.e2e.ts`, through `music_page.ts`): Chromium with the pinned SwiftShader flags plus `--autoplay-policy=user-gesture-required`
 * (the default policy, made explicit so the gesture test means something), the sound garden page,
 * an init script that counts `AudioContext` constructions and can fake `document.visibilityState`,
 * and typed access to `window.__toyart.audio` (§16.4). Not a test file.
 *
 * The page-side types are declared here because the e2e files run in Deno and the automation
 * surface of `@toyart/engine` is only reached through `page.evaluate`.
 *
 * @module
 */

import { type Browser, chromium, type Page } from "playwright";
import type { MusicAutomation } from "@toyart/engine"; // also the Window.__toyart declaration
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";
import type { AudioPlayRecord } from "./audio_plays.ts";

export { type AudioPlayRecord, loudestPlay, newPlays } from "./audio_plays.ts";

/** The audio e2e Chromium flags: the pinned SwiftShader flags and the explicit autoplay policy. */
export const AUDIO_CHROMIUM_FLAGS: readonly string[] = [
  ...SWIFTSHADER_FLAGS,
  "--autoplay-policy=user-gesture-required",
];

/** The sound garden page: automation on, no sandbox HUD, WebGL2, low Quality. */
export const SOUND_GARDEN_QUERY = "level=soundGarden&renderer=webgl2&quality=low&automation=1&ui=0";

/**
 * The music box page (M15 §12.1): automation on, no sandbox HUD, WebGL2, low Quality, and no
 * Luminance Guard readback (M18 §13.7): on SwiftShader that readback blocks the main thread for
 * tens to hundreds of ms per Frame and holds up beat timers and bar changes.
 */
export const MUSIC_BOX_QUERY =
  "level=musicBox&renderer=webgl2&quality=low&automation=1&ui=0&luminanceGuard=0";

/** Launch Playwright's Chromium with {@link AUDIO_CHROMIUM_FLAGS}. */
export function launchAudioBrowser(): Promise<Browser> {
  return chromium.launch({ args: [...AUDIO_CHROMIUM_FLAGS] });
}

/** `AudioState` (§3). */
export type AudioStateName = "unavailable" | "locked" | "starting" | "running" | "suspended";

/** `AudioStats` (§6.1). */
export interface AudioStatsJson {
  readonly state: AudioStateName;
  readonly voices: number;
  readonly maxVoices: number;
  readonly stolen: number;
  readonly refused: number;
  readonly decoded: number;
  readonly sfxVariants: number;
  readonly sfxWorklet: boolean;
  readonly reverb: string;
  readonly snapshot: string | null;
}

/** The JSON-safe part of `PlayOptions` the tests pass (§6.1). */
export interface PlayOptionsJson {
  readonly position?: { readonly x: number; readonly y: number; readonly z: number };
  readonly caption?: string;
  readonly indicate?: boolean;
  readonly bus?: string;
  readonly volumeDb?: number;
}

/** What `renderPreset` returns (§16.4): the sample summary and the path that rendered it. */
export interface RenderPresetJson {
  readonly hash: string;
  readonly length: number;
  readonly peak: number;
  readonly path: "worklet" | "main";
}

/** `window.__toyart.audio` (§16.4). */
export interface AudioAutomation {
  state(): AudioStateName;
  stats(): AudioStatsJson;
  recentPlays(): readonly AudioPlayRecord[];
  play(ref: string, options?: PlayOptionsJson): number;
  renderPreset(name: string, seed: number): Promise<RenderPresetJson>;
  measureDucking(): Promise<{ quietDb: number; duckedDb: number }>;
  measureMono(mono: boolean): Promise<number>;
  defineSfx(preset: unknown): void;
  /** `__toyart.audio.music` (M15 §11.3). */
  readonly music: MusicAutomation;
}

/** What the init script keeps on `window` (page side). */
export interface AudioProbe {
  /** `new AudioContext()` calls so far. */
  created: number;
  /** Every constructed context, oldest first. */
  readonly contexts: AudioContext[];
  /** The faked `document.visibilityState` is "hidden" while true. */
  hidden: boolean;
}

/** The page globals the audio tests read: automation, the sandbox's `game` and the probe. */
export interface AudioPageGlobals {
  readonly __toyart?: {
    readonly audio: AudioAutomation;
    find(filter?: { readonly with?: readonly string[]; readonly name?: string }): number[];
    get(entity: number, component: string): unknown;
  };
  readonly game?: {
    readonly world: {
      resource(name: "soundGarden"): {
        requestDrop(heightM: number): void;
        requestTopple(): void;
        readonly drops: number;
      };
    };
    readonly audio: { preload(sounds: readonly string[]): Promise<void> };
    readonly settings: { update(patch: Record<string, unknown>): void };
  };
  readonly __audioProbe: AudioProbe;
}

/**
 * Runs in the page before any script: wraps `AudioContext` to count constructions and makes
 * `document.visibilityState`/`hidden` follow `__audioProbe.hidden`, so a test can emulate a hidden
 * tab by flipping it and dispatching `visibilitychange`.
 */
export function installAudioProbe(): void {
  const probe: AudioProbe = { created: 0, contexts: [], hidden: false };
  const page = globalThis as unknown as {
    __audioProbe: AudioProbe;
    AudioContext?: typeof AudioContext;
  };
  page.__audioProbe = probe;
  const Native = page.AudioContext;
  if (Native !== undefined) {
    class CountedAudioContext extends Native {
      constructor(options?: AudioContextOptions) {
        super(options);
        probe.created++;
        probe.contexts.push(this);
      }
    }
    page.AudioContext = CountedAudioContext;
  }
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => probe.hidden ? "hidden" : "visible",
  });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => probe.hidden });
}

/** An audio page (sound garden or music box) with the probe installed and its console errors collected. */
export interface AudioPage {
  readonly page: Page;
  readonly consoleErrors: string[];
  /** TAE9808 warnings (the worklet fell back to the main thread); the gate wants none. */
  readonly workletWarnings: string[];
}

/** Opens the sound garden at 640×360 with the audio probe, and waits until `__toyart` is ready. */
export function openSoundGarden(browser: Browser): Promise<AudioPage> {
  return openAudioPage(browser, SOUND_GARDEN_QUERY);
}

/** The viewport of the audio pages. */
const AUDIO_VIEWPORT = { width: 640, height: 360 } as const;

/**
 * Opens the sandbox with `query` at `viewport` (640×360 by default) with the audio probe, and waits
 * until `__toyart` is ready.
 */
export async function openAudioPage(
  browser: Browser,
  query: string,
  viewport: { readonly width: number; readonly height: number } = AUDIO_VIEWPORT,
): Promise<AudioPage> {
  const page = await browser.newPage({ viewport: { ...viewport } });
  page.setDefaultTimeout(120_000); // SwiftShader on a CI runner compiles shaders slowly
  const consoleErrors: string[] = [];
  const workletWarnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
    if (m.text().includes("TAE9808")) workletWarnings.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.addInitScript(installAudioProbe);
  await page.goto(`${baseUrl}/?${query}`);
  await waitUntilReady(page, consoleErrors);
  return { page, consoleErrors, workletWarnings };
}

/** `__toyart.audio.state()`. */
export function audioState(page: Page): Promise<AudioStateName> {
  return page.evaluate(() => (globalThis as unknown as AudioPageGlobals).__toyart!.audio.state());
}

/** Waits until `__toyart.audio.state()` is `state`. */
export async function waitForAudioState(page: Page, state: AudioStateName): Promise<void> {
  await page.waitForFunction(
    (wanted) => (globalThis as unknown as AudioPageGlobals).__toyart!.audio.state() === wanted,
    state,
    { timeout: 30_000 },
  );
}

/**
 * The first user gesture: a click in the top-left corner of the canvas. The mouse barely moves
 * (from 0,0 to 1,1), and the sound garden's camera does not read look input anyway.
 */
export async function unlockAudio(page: Page): Promise<void> {
  await page.mouse.click(1, 1);
  await waitForAudioState(page, "running");
}

/** `__toyart.audio.recentPlays()`. */
export function recentPlays(page: Page): Promise<AudioPlayRecord[]> {
  return page.evaluate(() => [
    ...(globalThis as unknown as AudioPageGlobals).__toyart!.audio.recentPlays(),
  ]);
}
