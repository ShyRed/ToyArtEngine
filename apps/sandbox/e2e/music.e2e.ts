/**
 * The M15 music e2e test (contract §14.1, §14.3; own CI shard `music`): the built sandbox's music
 * box (`?level=musicBox`) in SwiftShader Chromium with the audio flags of `audio_page.ts`. One page,
 * in order, after the first click:
 *
 * 1. Bars (row 2): a `cozy-village` song at intensity 0, raised 0.3 → 0.5 → 0.7 → 0.9 in the middle
 *    of consecutive bars, turns `rhythm`, `melody`, `sparkle` and `tension` on exactly one bar after
 *    each step (one bar more for each boundary that passed while the page ran no task, recorded
 *    by a stall watch on the audio clock: such a boundary keeps the layers, §5.1);
 *    `setSection("B")` mid-bar switches on the next bar; every `changes()` entry has `atS` equal
 *    to `barTimeS` within 1 ms. The steps start once the Level's Texture Bakes are done.
 * 2. Stems (row 5): `score.toy-band-stems` and a `bouncy-meadow` song, each started at intensity 0
 *    and raised 0.3 → 0.5 → 0.7 once per bar, change the same layers on the same bars.
 * 3. Beat timing (row 3): 60 s of `clock.onBeat` calls: no missing or repeated beat, the median of
 *    `firedPerfMs − expectedPerfMs` within ±2 ms and its 95th percentile ≤ 5 ms (the max is
 *    logged; both limits are timing budgets of `timing_budget.ts`). Beats a main-thread stall held
 *    up (§14.4: due while the page ran no task, fired as it came back) are logged and left out, at
 *    most a quarter of them.
 * 4. MIDI (row 4): `playMidi("midi.shop-tune")` schedules `musicBox`, `bass` and `feltDrums` notes
 *    and `stats().missed` stays 0.
 * 5. Stall (row 6): three 100 ms main-thread stalls during playback leave `stats().late` at 0, and
 *    every recent note still sits on the tune's eighth-note grid.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { explainedByMainThread, startMainThreadLog } from "./main_thread_log.ts";
import type { Page } from "playwright";
import { launchAudioBrowser, unlockAudio } from "./audio_page.ts";
import {
  logBeats,
  musicChanges,
  musicState,
  musicStats,
  openMusicBox,
  playAndWait,
  recentNotes,
  runIntensityScript,
  stall,
  waitForGenerationIdle,
  waitForMidBar,
} from "./music_page.ts";
import {
  allowedChangeBars,
  beatTimingStats,
  layerChangeOffsets,
  MAX_STALLED_SHARE,
  splitStalledBeats,
} from "./music_timing.ts";
import { SHOP_TUNE_BPM } from "../../../tools/assets/toys/music_box_tunes.ts";
import { TOY_BAND_STEMS_SCORE_NAME } from "../src/levels/toy_band_stems.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/** Largest distance of a change from its bar's clock time, s (§14.1). */
const BAR_TOLERANCE_S = 0.001;
/** How long the beat timing statistic records, ms (§14.1). */
const BEAT_LOG_MS = 60_000;
/** Largest |median| of fired − expected, ms (§14.1). */
const MEDIAN_LIMIT_MS = 2;
/** Largest 95th percentile of fired − expected, ms (§14.1). */
const P95_LIMIT_MS = 5;
/** Stalls of the stall step and their length, ms (§14.1). */
const STALLS = 3;
const STALL_MS = 100;
/** The layers of the stems score, shared with a procedural song. */
const SHARED_LAYERS = ["base", "rhythm", "melody", "sparkle"];

/** Step 1. */
async function barChanges(page: Page): Promise<void> {
  const score = await playAndWait(page, { kind: "style", name: "cozy-village", intensity: 0 });
  const run = await runIntensityScript(page, score, [0.3, 0.5, 0.7, 0.9]);
  const expected = ["rhythm", "melody", "sparkle", "tension"];
  expected.forEach((layer, step) => {
    const on = run.changes.find((change) =>
      change.kind === "layer" && change.name === layer && change.on
    );
    assert(on !== undefined, `${layer} turned on (changes ${JSON.stringify(run.changes)})`);
    // The bar after the step, unless that boundary passed while the page ran no task (§5.1).
    const allowed = allowedChangeBars(
      run.stepBars[step],
      (bar) => run.barStartS[bar] ?? Number.NaN,
      run.audioStalls,
    );
    const stalls = run.audioStalls.map(([from, to]) => `${from.toFixed(3)}..${to.toFixed(3)} s`);
    assert(
      allowed.includes(on.bar),
      `${layer} enters on bar ${on.bar}, not the bar after its step (${allowed.join(" or ")}; ` +
        `step in bar ${run.stepBars[step]}, bar starts ${JSON.stringify(run.barStartS)}, ` +
        `stalls ${stalls.join(", ") || "none"})`,
    );
    if (on.bar !== allowed[0]) {
      console.log(
        `music.e2e: ${layer} entered on bar ${on.bar}: the start of bar ${allowed[0]} ` +
          `(${run.barStartS[allowed[0]]?.toFixed(3)} s) passed in a main-thread stall`,
      );
    }
  });
  const bar = await waitForMidBar(page, score, 0, { section: "B" });
  await waitForMidBar(page, score, bar + 1);
  const changes = await musicChanges(page);
  const section = changes.find((change) => change.kind === "section" && change.bar > bar);
  assertEquals(section?.name, "B", `a switch to B (changes ${JSON.stringify(changes)})`);
  assertEquals(section?.bar, bar + 1, "the section switches on the next bar");
  for (const change of changes) {
    assert(
      Math.abs(change.atS - change.barTimeS) <= BAR_TOLERANCE_S,
      `${change.kind} ${change.name} at ${change.atS} s, its bar at ${change.barTimeS} s`,
    );
  }
}

/** Step 2. */
async function stemsMatchProcedural(page: Page): Promise<void> {
  const offsets: string[][] = [];
  for (
    const request of [
      { kind: "score", name: TOY_BAND_STEMS_SCORE_NAME, intensity: 0 },
      { kind: "style", name: "bouncy-meadow", intensity: 0 },
    ] as const
  ) {
    const score = await playAndWait(page, request);
    const run = await runIntensityScript(page, score, [0.3, 0.5, 0.7]);
    offsets.push(layerChangeOffsets(run.changes, SHARED_LAYERS, run.stepBars[0]));
  }
  assertEquals(offsets[0], ["rhythm on +1", "melody on +2", "sparkle on +3"], "stems");
  assertEquals(offsets[1], offsets[0], "the procedural song changes on the same bars");
}

/** Step 3. */
async function beatTiming(page: Page): Promise<void> {
  const { bpm, score } = await musicState(page);
  const { beats, stalls } = await logBeats(page, BEAT_LOG_MS);
  const all = beatTimingStats(beats);
  const { judged, stalled } = splitStalledBeats(beats, stalls);
  const stats = beatTimingStats(judged);
  const line = (s: typeof stats) =>
    `median ${s.medianMs.toFixed(2)} ms, p95 ${s.p95Ms.toFixed(2)} ms, max ${
      s.maxMs.toFixed(2)
    } ms, min ${s.minMs.toFixed(2)} ms`;
  console.log(
    `music.e2e beat timing (${score}, ${bpm.toFixed(1)} BPM): ${all.count} beats, ${line(all)}; ` +
      `${stalled.length} held up by main-thread stalls (${stalls.length} stalls); ` +
      `judged ${stats.count}: ${line(stats)}`,
  );
  for (const beat of stalled) {
    console.log(
      `music.e2e: beat ${beat.beat} ${beat.lateMs.toFixed(1)} ms late in a ${
        beat.stallMs.toFixed(0)
      } ms stall`,
    );
  }
  const expectedBeats = bpm * BEAT_LOG_MS / 60_000;
  assert(all.count >= expectedBeats * 0.95, `${all.count} beats of ${expectedBeats}`);
  assertEquals(all.breaks, [], "no missing or repeated beat");
  assert(
    stalled.length <= MAX_STALLED_SHARE * all.count,
    `${stalled.length} of ${all.count} beats held up by main-thread stalls: the music box page ` +
      `no longer keeps its main thread mostly idle (M15 §0.1)`,
  );
  // Deterministic above: no missing or repeated beat (`breaks`, from the Music Clock's beat
  // numbers). When `onBeat` ran on the main thread is wall time: timing budgets.
  checkTimingBudget({
    name: "music beat lateness |median|",
    measuredMs: Math.abs(stats.medianMs),
    limitMs: MEDIAN_LIMIT_MS,
    detail: line(stats),
  });
  checkTimingBudget({
    name: "music beat lateness 95th percentile",
    measuredMs: stats.p95Ms,
    limitMs: P95_LIMIT_MS,
    detail: line(stats),
  });
}

/** Step 4. */
async function midi(page: Page): Promise<void> {
  await playAndWait(page, { kind: "midi", name: "midi.shop-tune" });
  // After the 1.5 s crossfade the previous song stops scheduling; the last 30 notes (about 3 s of
  // the tune) are the tune's alone.
  await page.waitForTimeout(6_000);
  const notes = (await recentNotes(page)).slice(-30);
  const instruments = [...new Set(notes.map((note) => note.instrument))].sort();
  assertEquals(instruments, ["bass", "feltDrums", "musicBox"], "the General MIDI mapping");
  assertEquals((await musicStats(page)).missed, 0, "no note missed");
}

/** Step 5. */
async function stalls(page: Page): Promise<void> {
  const before = await musicStats(page);
  for (let i = 0; i < STALLS; i++) {
    await stall(page, STALL_MS);
    await page.waitForTimeout(1_000);
  }
  const after = await musicStats(page);
  assertEquals(after.late, 0, "no note scheduled late");
  assert(after.scheduled > before.scheduled, "notes kept coming");
  const eighthS = 60 / SHOP_TUNE_BPM / 2;
  // The last 50 notes (about 5 s of the tune) span the three stalls and the lookahead after them.
  const notes = (await recentNotes(page)).slice(-50);
  const first = notes[0].timeS;
  for (const note of notes) {
    const steps = (note.timeS - first) / eighthS;
    const offMs = Math.abs(steps - Math.round(steps)) * eighthS * 1000;
    assert(offMs <= 1, `${note.instrument} ${note.note} at ${note.timeS} s is ${offMs} ms off`);
  }
}

Deno.test({
  name: "music: bar-quantized layers and sections, stems like songs, beat timing, MIDI and stalls",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchAudioBrowser();
    try {
      const { page, consoleErrors, workletWarnings } = await openMusicBox(browser);
      await startMainThreadLog(page);
      const explained = (check: () => Promise<void>) =>
        explainedByMainThread([{ page, label: "music box" }], check);
      // Since M21 the deferred Texture Bakes hold the main thread for long Frames after the first
      // playable Frame: the timed steps start once they are done.
      await waitForGenerationIdle(page);
      await unlockAudio(page);
      await t.step(
        "layers and sections change on bar boundaries",
        () => explained(() => barChanges(page)),
      );
      await t.step(
        "stems and a procedural song change on the same bars",
        () => stemsMatchProcedural(page),
      );
      await t.step(
        "beat events fire within 5 ms over 60 s",
        () => explained(() => beatTiming(page)),
      );
      await t.step("a MIDI tune plays through the Toy Instruments", () => midi(page));
      await t.step("100 ms stalls leave no gap", () => stalls(page));
      assertEquals(consoleErrors, [], "console errors");
      assertEquals(workletWarnings, [], "TAE9808: the AudioWorklet fell back to the main thread");
    } finally {
      await browser.close();
    }
  },
});
