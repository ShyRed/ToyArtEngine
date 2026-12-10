import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  DESYNC_TOLERANCE_M,
  evaluateSoak,
  formatSoakSummary,
  KB,
  liveGrowthOf,
  liveHeapPeak,
  liveReferenceAtS,
  liveReferenceSettleS,
  MB,
  soakFailure,
  type SoakLimits,
  type SoakRunData,
} from "./soak_report.ts";
import type { SoakSample } from "./soak_sampler.ts";

const LIMITS: SoakLimits = {
  tickMs: 10,
  downstreamKBps: 16,
  heapGrowthRatio: 0.1,
  heapGrowthSlackMb: 16,
  desyncM: DESYNC_TOLERANCE_M,
};

/** A sample at `atS` with two bots that received `kbps` each since 0 s. */
function sample(
  atS: number,
  options: { p95?: number | null; kbps?: number; heapMb?: number } = {},
): SoakSample {
  const tick = options.p95 === null ? null : { meanMs: 1, p95Ms: options.p95 ?? 4, maxMs: 8 };
  const bytes = Math.round(atS * (options.kbps ?? 10) * KB);
  return {
    atS,
    tick,
    tickProfile: null,
    players: 2,
    process: {
      workingSetBytes: 200 * MB,
      gcHeapBytes: (options.heapMb ?? 40) * MB,
      gcCollections: 3,
    },
    botBytes: [bytes, bytes],
  };
}

function run(overrides: Partial<SoakRunData> = {}): SoakRunData {
  return {
    config: {
      url: "http://127.0.0.1:5080",
      bots: 2,
      minutes: 2,
      level: "level.open-world",
      latencyMs: 60,
      jitterMs: 20,
      lossPercent: 1,
      browser: "none",
      seed: 7,
    },
    startedAt: "2026-12-07T10:00:00.000Z",
    durationS: 120,
    warmupS: 60,
    samples: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120].map((atS) => sample(atS)),
    serverLiveHeap: [{ atS: 30, bytes: 30 * MB }, { atS: 120, bytes: 32 * MB }],
    samplerErrors: [],
    desync: [{ atS: 70, observer: 0, observed: 1, distanceM: 0.02 }],
    connections: { unexpectedDisconnects: 0, resumes: 0, refusedJoins: 0, corrections: 0 },
    browser: null,
    ...overrides,
  };
}

function check(data: SoakRunData, name: string) {
  const found = evaluateSoak(data, LIMITS).checks.find((entry) => entry.name === name);
  assert(found !== undefined, `no check ${name}`);
  return found;
}

Deno.test("a healthy run passes every check and has no failure", () => {
  const report = evaluateSoak(run(), LIMITS);
  assertEquals(report.checks.map((entry) => entry.name), [
    "Server tick",
    "Downstream",
    "Server memory",
    "Desync",
    "Connections",
  ]);
  assert(report.passed);
  assertEquals(soakFailure(report), null);
  assertEquals(report.type, "soakReport");
});

Deno.test("the tick check reads only samples after the warm-up", () => {
  const samples = run().samples.map((entry) =>
    entry.atS < 60 ? sample(entry.atS, { p95: 40 }) : entry
  );
  assert(check(run({ samples }), "Server tick").passed);
  const late = run().samples.map((entry) => entry.atS === 90 ? sample(90, { p95: 10.5 }) : entry);
  const failed = check(run({ samples: late }), "Server tick");
  assertEquals(failed.passed, false);
  assertStringIncludes(failed.detail, "10.50 ms");
  const unanswered = run().samples.map((entry) =>
    entry.atS === 100 ? sample(100, { p95: null }) : entry
  );
  assertStringIncludes(
    check(run({ samples: unanswered }), "Server tick").detail,
    "without an answer",
  );
});

Deno.test("downstream is the mean over bots of bytes per second after the warm-up", () => {
  assert(
    check(run({ samples: run().samples.map((s) => sample(s.atS, { kbps: 16 })) }), "Downstream")
      .passed,
  );
  const heavy = check(
    run({ samples: run().samples.map((s) => sample(s.atS, { kbps: 17 })) }),
    "Downstream",
  );
  assertEquals(heavy.passed, false);
  assertStringIncludes(heavy.value, "mean 17.00 KB/s");
  // A Chunk burst during the warm-up does not count.
  const burst = run().samples.map((s) =>
    s.atS <= 60 ? { ...sample(s.atS), botBytes: [s.atS * 100 * KB, s.atS * 100 * KB] } : {
      ...sample(s.atS),
      botBytes: [60 * 100 * KB + (s.atS - 60) * 8 * KB, 60 * 100 * KB + (s.atS - 60) * 8 * KB],
    }
  );
  const calm = check(run({ samples: burst }), "Downstream");
  assert(calm.passed, calm.detail);
  assertStringIncludes(calm.value, "mean 8.00 KB/s");
});

Deno.test("a run shorter than the warm-up fails the window checks with the reason", () => {
  const short = run({ durationS: 50, samples: [10, 20, 30, 40, 50].map((atS) => sample(atS)) });
  const report = evaluateSoak(short, LIMITS);
  assertEquals(report.passed, false);
  assertStringIncludes(check(short, "Server tick").detail, "60 s warm-up");
  assertStringIncludes(check(short, "Downstream").detail, "fewer than 2 samples");
});

Deno.test("the server's live heap may grow 10 % plus 16 MB from a quarter of the run", () => {
  // The live heap at 25 % is 40 MB: the limit is 40 × 1.1 + 16 = 60 MB.
  const live = (endMb: number) => [{ atS: 30, bytes: 40 * MB }, { atS: 120, bytes: endMb * MB }];
  assert(check(run({ serverLiveHeap: live(60) }), "Server memory").passed);
  const leak = check(run({ serverLiveHeap: live(61) }), "Server memory");
  assertEquals(leak.passed, false);
  assertStringIncludes(leak.detail, "61.0 MB (limit 60.0 MB)");
  // Heaps read after whatever collection ran last (the samples) do not count: only live heaps.
  const garbage = run().samples.map((s) => sample(s.atS, { heapMb: 30 + s.atS }));
  assert(check(run({ samples: garbage }), "Server memory").passed);
  const unmeasured = check(run({ serverLiveHeap: [{ atS: 30, bytes: MB }] }), "Server memory");
  assertEquals(unmeasured.passed, false);
  assertStringIncludes(unmeasured.detail, "not measured");
  assertEquals(liveGrowthOf([], LIMITS), null);
  assertEquals(liveReferenceAtS(120), 30);
  // The browser's reference waits for its Open World at most until three quarters of the run
  // (M24 §3.5 implementation note (CI)), which leaves a quarter for the growth to show.
  assertEquals(liveReferenceAtS(120) + liveReferenceSettleS(120), 90);
});

Deno.test("desync fails over 0.1 m and when no pair ever saw each other", () => {
  const off = check(
    run({ desync: [{ atS: 80, observer: 3, observed: 5, distanceM: 0.25 }] }),
    "Desync",
  );
  assertEquals(off.passed, false);
  assertStringIncludes(off.detail, "bot 3 saw bot 5 0.250 m off");
  const unseen = check(
    run({ desync: [{ atS: 80, observer: 0, observed: 1, distanceM: null }] }),
    "Desync",
  );
  assertEquals(unseen.passed, false);
  const lone = run({ desync: [] });
  assert(check({ ...lone, config: { ...lone.config, bots: 1 } }, "Desync").passed);
});

Deno.test("any drop or refused join fails the connections check", () => {
  const dropped = check(
    run({ connections: { unexpectedDisconnects: 1, resumes: 1, refusedJoins: 0, corrections: 0 } }),
    "Connections",
  );
  assertEquals(dropped.passed, false);
  const refused = check(
    run({ connections: { unexpectedDisconnects: 0, resumes: 0, refusedJoins: 2, corrections: 0 } }),
    "Connections",
  );
  assertStringIncludes(refused.value, "2 refused joins");
});

Deno.test("the browser session checks heap, growth and console errors", () => {
  const healthy = run({
    browser: {
      device: "mobile",
      heapBudgetMb: 256,
      samples: [
        { atS: 30, usedJSHeapSize: 100 * MB, liveBytes: 55 * MB },
        { atS: 120, usedJSHeapSize: 120 * MB, liveBytes: 65 * MB },
      ],
      liveHeap: [{ atS: 30, bytes: 60 * MB }, { atS: 120, bytes: 70 * MB }],
      consoleErrors: [],
    },
  });
  const report = evaluateSoak(healthy, LIMITS);
  assert(report.passed);
  assertEquals(report.checks.slice(5).map((entry) => entry.name), [
    "Browser (mobile) heap",
    "Browser (mobile) heap growth",
    "Browser (mobile) console",
  ]);
  const heavy = evaluateSoak(
    run({
      browser: {
        device: "mobile",
        heapBudgetMb: 256,
        samples: [
          { atS: 30, usedJSHeapSize: 100 * MB, liveBytes: 60 * MB },
          { atS: 120, usedJSHeapSize: 300 * MB, liveBytes: 270 * MB },
        ],
        liveHeap: [{ atS: 30, bytes: 60 * MB }, { atS: 120, bytes: 90 * MB }],
        consoleErrors: ["boom"],
      },
    }),
    LIMITS,
  );
  assertEquals(heavy.checks.slice(5).map((entry) => entry.passed), [false, false, false]);
});

Deno.test("a failed report becomes TAE9720 naming each failed check, and the table shows it", () => {
  const report = evaluateSoak(
    run({ connections: { unexpectedDisconnects: 2, resumes: 0, refusedJoins: 0, corrections: 0 } }),
    LIMITS,
  );
  const error = soakFailure(report);
  assertEquals(error?.code, "TAE9720");
  assertStringIncludes(error!.message, "Connections: 2 drops");
  const table = formatSoakSummary(report);
  assertStringIncludes(table, "FAIL  Connections");
  assertStringIncludes(table, "pass  Server tick");
  assertStringIncludes(table, "Soak checks failed (TAE9720).");
  assertStringIncludes(table, "Soak: 2 bots, 120 s on level.open-world");
});

Deno.test("ADR 0136: the browser heap budget judges live samples after a collection, never raw peaks", () => {
  const browser = (samples: { usedJSHeapSize: number; liveBytes: number | null }[]) =>
    run({
      browser: {
        device: "desktop",
        heapBudgetMb: 512,
        samples: samples.map((sample, index) => ({ atS: 30 + 10 * index, ...sample })),
        liveHeap: [{ atS: 30, bytes: 400 * MB }, { atS: 120, bytes: 405 * MB }],
        consoleErrors: [],
      },
    });
  // A raw reading holds garbage: 605 MB raw is fine when the live heap stays at 430 MB.
  const garbage = browser([
    { usedJSHeapSize: 527 * MB, liveBytes: 424 * MB },
    { usedJSHeapSize: 605 * MB, liveBytes: 430 * MB },
  ]);
  const passedCheck = check(garbage, "Browser (desktop) heap");
  assert(passedCheck.passed, passedCheck.detail);
  assertStringIncludes(passedCheck.value, "live max 430.0 MB (raw 605.0)");
  // A live sample over the budget fails, whatever the raw reading said.
  const leak = check(
    browser([{ usedJSHeapSize: 500 * MB, liveBytes: 520 * MB }]),
    "Browser (desktop) heap",
  );
  assert(!leak.passed);
  assertStringIncludes(leak.detail, "the live JS heap reached 520.0 MB after a full collection");
  // The growth measurements are live heaps too and count for the peak.
  assertEquals(liveHeapPeak(garbage.browser!), 430 * MB);
  assertEquals(
    liveHeapPeak({ ...garbage.browser!, samples: [], liveHeap: [{ atS: 1, bytes: 9 * MB }] }),
    9 * MB,
  );
  // Without any live measurement the check fails rather than trusting raw readings.
  const none = run({
    browser: {
      device: "mobile",
      heapBudgetMb: 256,
      samples: [{ atS: 30, usedJSHeapSize: 10 * MB, liveBytes: null }],
      liveHeap: [],
      consoleErrors: [],
    },
  });
  assertEquals(liveHeapPeak(none.browser!), null);
  assert(!check(none, "Browser (mobile) heap").passed);
});
