/**
 * Page helpers of the M15 music e2e test (`music.e2e.ts`, contract §14.1) on top of
 * `audio_page.ts`: the music box page, typed calls into `window.__toyart.audio.music` (§11.3),
 * starting a request and waiting until it plays, waiting for the middle of a bar, and running an
 * intensity script that steps once per bar. Not a test file.
 *
 * @module
 */

import type { Browser, Page } from "playwright";
import type { MusicAutomationState, MusicStats } from "@toyart/engine";
import {
  type AudioPage,
  type AudioPageGlobals,
  MUSIC_BOX_QUERY,
  openAudioPage,
} from "./audio_page.ts";
import {
  type AudioStallWindow,
  type BeatTiming,
  type ChangeRecord,
  newChanges,
  STALL_GAP_MS,
  type StallWindow,
} from "./music_timing.ts";

/** One scheduled note (`recentNotes()`). */
export interface NoteRecord {
  readonly instrument: string;
  readonly note: number;
  readonly velocity: number;
  readonly layer: string;
  readonly timeS: number;
}

/** A music request the test makes through automation. */
export type MusicRequest =
  | { readonly kind: "style"; readonly name: string; readonly intensity?: number }
  | { readonly kind: "score"; readonly name: string; readonly intensity?: number }
  | { readonly kind: "midi"; readonly name: string; readonly intensity?: number };

/**
 * Viewport of the music box page: small, so SwiftShader's rendering leaves the main thread mostly
 * idle (M15 §0.1) and beat timers are not held up behind Frames; the test reads no pixels.
 */
export const MUSIC_BOX_VIEWPORT = { width: 320, height: 180 } as const;

/** Opens the music box page (`?level=musicBox`) with the audio probe. */
export function openMusicBox(browser: Browser): Promise<AudioPage> {
  return openAudioPage(browser, MUSIC_BOX_QUERY, MUSIC_BOX_VIEWPORT);
}

/**
 * Waits for `__toyart.generation.whenIdle()`: the Level's generated content is applied and every
 * Texture Bake is resident (M21 §11.2). Bakes the Generation Cache missed render after the first
 * playable Frame, and on SwiftShader each one holds the main thread for a long Frame; the timed
 * steps start after them.
 */
export async function waitForGenerationIdle(page: Page): Promise<void> {
  await page.evaluate(() =>
    (globalThis as unknown as { __toyart: { generation: { whenIdle(): Promise<void> } } })
      .__toyart.generation.whenIdle()
  );
}

/** `__toyart.audio.music.state()`. */
export function musicState(page: Page): Promise<MusicAutomationState> {
  return page.evaluate(() =>
    (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.state()
  );
}

/** `__toyart.audio.music.stats()`. */
export function musicStats(page: Page): Promise<MusicStats> {
  return page.evaluate(() =>
    (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.stats()
  );
}

/** `__toyart.audio.music.changes()`. */
export function musicChanges(page: Page): Promise<ChangeRecord[]> {
  return page.evaluate(() => [
    ...(globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.changes(),
  ]);
}

/** `__toyart.audio.music.recentNotes()`. */
export function recentNotes(page: Page): Promise<NoteRecord[]> {
  return page.evaluate(() => [
    ...(globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.recentNotes(),
  ]);
}

/** `__toyart.audio.music.setIntensity(value)`. */
export function setIntensity(page: Page, value: number): Promise<void> {
  return page.evaluate(
    (target) =>
      (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.setIntensity(target),
    value,
  );
}

/** `__toyart.audio.music.setSection(name)`. */
export function setSection(page: Page, name: string): Promise<void> {
  return page.evaluate(
    (section) =>
      (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.setSection(section),
    name,
  );
}

/** `__toyart.audio.music.stall(ms)`: blocks the page's main thread. */
export function stall(page: Page, ms: number): Promise<void> {
  return page.evaluate(
    (duration) => (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.stall(duration),
    ms,
  );
}

/** Makes `request` and waits until it plays (`started()`); returns the score name. */
export async function playAndWait(page: Page, request: MusicRequest): Promise<string> {
  await page.evaluate(async (wanted) => {
    const music = (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music;
    const options = wanted.intensity === undefined ? {} : { intensity: wanted.intensity };
    if (wanted.kind === "style") music.playStyle(wanted.name, options);
    else if (wanted.kind === "score") music.playScore(wanted.name, options);
    else music.playMidi(wanted.name, options);
    await music.started();
  }, request);
  const state = await musicState(page);
  return state.score ?? "";
}

/** A change {@link waitForMidBar} makes in the same page task that saw the middle of the bar. */
export type MidBarChange =
  | { readonly intensity: number; readonly section?: undefined }
  | { readonly section: string; readonly intensity?: undefined };

/**
 * Waits until `score` plays at beat 1.5..2.5 of a bar (the middle of a 4/4 bar, far from both
 * boundaries) in bar `minBar` or later; returns that bar (counted from the score start). With
 * `change`, sets it in the same page task that saw the middle of the bar: a separate call would
 * land a round trip and maybe a few long Frames later, on a slow runner within the 0.3 s the
 * music is scheduled ahead (or past the bar), and the change would correctly take a bar more.
 */
export async function waitForMidBar(
  page: Page,
  score: string,
  minBar: number,
  change?: MidBarChange,
): Promise<number> {
  const handle = await page.waitForFunction(
    ([name, first, wanted]) => {
      const music = (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music;
      const state = music.state();
      if (state.score !== name || state.bpm === 0) return false;
      const bar = Math.floor(state.beat / state.beatsPerBar);
      const inBar = state.beat - bar * state.beatsPerBar;
      if (bar < first || inBar < 1.5 || inBar >= 2.5) return false;
      if (wanted?.intensity !== undefined) music.setIntensity(wanted.intensity);
      if (wanted?.section !== undefined) music.setSection(wanted.section);
      // An object, not the bar itself: bar 0 is falsy and would keep waitForFunction waiting.
      return { bar };
    },
    [score, minBar, change ?? null] as const,
    { timeout: 30_000, polling: 20 },
  ).catch(async (error) => {
    const state = await musicState(page);
    throw new Error(
      `waitForMidBar(${score}, bar >= ${minBar}): ${JSON.stringify(state)}: ${error}`,
    );
  });
  return (await handle.jsonValue() as { bar: number }).bar;
}

/** What {@link runIntensityScript} saw. */
export interface ScriptRun {
  /** Bar of each step, counted from the score start. */
  readonly stepBars: readonly number[];
  /** Changes recorded after the first step, through two bars after the last one. */
  readonly changes: readonly ChangeRecord[];
  /**
   * Audio time (s) at which each bar from the first step's through two after the last step's
   * starts, by bar: the boundaries the engine decides layer changes on.
   */
  readonly barStartS: Readonly<Record<number, number>>;
  /** The stretches in which the page ran no task while the script ran, on the audio clock. */
  readonly audioStalls: readonly AudioStallWindow[];
}

/**
 * Sets each intensity of `steps` in the middle of consecutive bars of `score`, then waits two more
 * bars so every change has been scheduled, and returns the bars, the new changes, the bars' audio
 * times and the stalls a watch recorded meanwhile (see {@link startStallWatch}).
 */
export async function runIntensityScript(
  page: Page,
  score: string,
  steps: readonly number[],
): Promise<ScriptRun> {
  const before = await musicChanges(page);
  const stepBars: number[] = [];
  await startStallWatch(page);
  let bar = -1;
  try {
    for (const value of steps) {
      bar = await waitForMidBar(page, score, bar + 1, { intensity: value });
      stepBars.push(bar);
    }
    await waitForMidBar(page, score, bar + 2);
  } catch (error) {
    await stopStallWatch(page).catch(() => {});
    throw error;
  }
  const stalls = await stopStallWatch(page);
  const barStartS = await page.evaluate(([first, last]) => {
    const game = (globalThis as unknown as { game: MusicClockGlobals }).game;
    const clock = game.audio.music.clock;
    const times: Record<number, number> = {};
    for (let b = first; b <= last; b++) times[b] = clock.timeOfBeat(b * clock.beatsPerBar);
    return times;
  }, [stepBars[0], bar + 2] as const);
  return {
    stepBars,
    changes: newChanges(before, await musicChanges(page)),
    barStartS,
    audioStalls: stalls.map((stall) => [stall.startAudioS, stall.endAudioS] as const),
  };
}

/** The part of the sandbox's `globalThis.game` the music helpers read. */
interface MusicClockGlobals {
  readonly audio: {
    readonly runtime: { readonly context: { readonly currentTime: number } } | null;
    readonly music: {
      readonly clock: { readonly beatsPerBar: number; timeOfBeat(beat: number): number };
    };
  };
}

/**
 * A stall window with both clocks: `performance.now()` (ms) and the audio context's `currentTime`
 * (s, NaN before the audio runtime exists) at the two heartbeat ticks around it.
 */
export interface ClockedStall {
  readonly startMs: number;
  readonly endMs: number;
  readonly startAudioS: number;
  readonly endAudioS: number;
}

/** The stall watch's page-side state. */
interface StallWatch {
  readonly stalls: [number, number, number, number][];
  readonly stop: () => void;
}

/**
 * Starts a stall watch in the page (one at a time): a 1 ms `setInterval` heartbeat (4 ms after the
 * browser's clamp, a few microseconds of work per tick) that records every interval longer than
 * {@link STALL_GAP_MS} as a {@link ClockedStall}: a time in which the page ran no task, so no beat
 * timer and no music scheduler pass could run either.
 */
export async function startStallWatch(page: Page): Promise<void> {
  await page.evaluate((gapMs) => {
    const game = (globalThis as unknown as { game?: MusicClockGlobals }).game;
    const audioNow = () => game?.audio.runtime?.context.currentTime ?? Number.NaN;
    const stalls: [number, number, number, number][] = [];
    let last = performance.now();
    let lastAudio = audioNow();
    const heartbeat = setInterval(() => {
      const now = performance.now();
      const audio = audioNow();
      if (now - last > gapMs) stalls.push([last, now, lastAudio, audio]);
      last = now;
      lastAudio = audio;
    }, 1);
    const watch: StallWatch = { stalls, stop: () => clearInterval(heartbeat) };
    Object.assign(globalThis, { __musicStallWatch: watch });
  }, STALL_GAP_MS);
}

/** Stops the stall watch {@link startStallWatch} started and returns what it recorded. */
export async function stopStallWatch(page: Page): Promise<ClockedStall[]> {
  const stalls = await page.evaluate(() => {
    const watch = (globalThis as unknown as { __musicStallWatch: StallWatch }).__musicStallWatch;
    watch.stop();
    return watch.stalls;
  });
  return stalls.map(([startMs, endMs, startAudioS, endAudioS]) => ({
    startMs,
    endMs,
    startAudioS,
    endAudioS,
  }));
}

/** What {@link logBeats} returns. */
export interface BeatLog {
  readonly beats: BeatTiming[];
  /** The stretches in which the page ran no task, recorded over the same time (§14.4). */
  readonly stalls: StallWindow[];
}

/** Starts the beat log and a stall watch ({@link startStallWatch}), waits `ms`, returns both. */
export async function logBeats(page: Page, ms: number): Promise<BeatLog> {
  await startStallWatch(page);
  await page.evaluate(() =>
    (globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.startBeatLog()
  );
  await page.waitForTimeout(ms);
  const beats = await page.evaluate(() => [
    ...(globalThis as unknown as AudioPageGlobals).__toyart!.audio.music.stopBeatLog(),
  ]);
  const stalls = await stopStallWatch(page);
  return { beats, stalls: stalls.map((stall) => [stall.startMs, stall.endMs] as const) };
}
