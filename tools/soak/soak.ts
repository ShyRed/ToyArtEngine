/**
 * `deno task soak` (QA-07, PERF-04; M18 contract §16, ADR 0122): headless Soak Bots on one Open
 * World with simulated latency, jitter and loss, sampled through the Admin API and checked against
 * the budget file. Without `--url` it starts the DevHost with soak configuration and stops it
 * afterwards; with `--url` it needs `TOYART_SOAK_ADMIN_KEY`. Exit codes: 0 all checks passed,
 * 1 a check failed (TAE9720), 2 the setup failed (TAE9721).
 *
 * Usage: `deno run -A tools/soak/soak.ts [--url <server>] [--bots 64] [--minutes 2] [--level <id>]
 * [--latency 60] [--jitter 20] [--loss 1] [--browser none|desktop|mobile] [--seed 7] [--report <file>]`
 *
 * @module
 */

import { readBudgets } from "../perf/budgets.ts";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { type BotPosition } from "./bot_paths.ts";
import { SoakBot } from "./bot.ts";
import type { BrowserSession } from "./browser_session.ts";
import { compareBotPairs } from "./soak_desync.ts";
import { parseSoakArgs, type SoakOptions, warmupSecondsOf } from "./soak_args.ts";
import { SoakClock } from "./soak_clock.ts";
import { localPath, type SoakHost, startSoakHost } from "./soak_host.ts";
import {
  DESYNC_TOLERANCE_M,
  type DesyncObservation,
  evaluateSoak,
  formatSoakSummary,
  type LiveHeap,
  liveReferenceAtS,
  liveReferenceSettleS,
  soakFailure,
  type SoakLimits,
  type SoakReport,
} from "./soak_report.ts";
import { createSoakAdminApi, SAMPLE_INTERVAL_MS, SoakSampler } from "./soak_sampler.ts";

/** The environment variable with the Admin API Key of a `--url` server. */
export const SOAK_ADMIN_KEY_VARIABLE = "TOYART_SOAK_ADMIN_KEY";
/** Bots that sign in and join at the same time (the rest wait their turn). */
const JOIN_CONCURRENCY = 8;

/** A setup step that failed: exit 2 with TAE9721. */
class SetupFailure extends Error {
  constructor(readonly step: string, override readonly cause: unknown) {
    super(step);
  }
}

/** Runs a soak and returns its exit code. */
export async function runSoak(options: SoakOptions): Promise<number> {
  let host: SoakHost | null = null;
  const bots: SoakBot[] = [];
  let browser: BrowserSession | null = null;
  try {
    const budgets = await setup("reading tools/perf/budgets.json", () => readBudgets());
    const limits: SoakLimits = {
      tickMs: budgets.limits.server.tickMs,
      downstreamKBps: budgets.limits.server.downstreamKBps,
      heapGrowthRatio: budgets.limits.soak.heapGrowthRatio,
      heapGrowthSlackMb: budgets.limits.soak.heapGrowthSlackMb,
      desyncM: DESYNC_TOLERANCE_M,
    };
    let origin: string;
    let adminKey: string;
    if (options.url === null) {
      console.log("Starting the DevHost (dotnet run -c Release) with soak configuration …");
      host = await setup("starting the DevHost", () =>
        startSoakHost({
          players: options.bots + (options.browser === "none" ? 0 : 1),
          servePages: options.browser !== "none",
        }));
      origin = host.origin;
      adminKey = host.adminKey;
    } else {
      origin = options.url;
      adminKey = Deno.env.get(SOAK_ADMIN_KEY_VARIABLE) ?? "";
      if (adminKey === "") {
        throw new SetupFailure(
          "reading the Admin API Key",
          `${SOAK_ADMIN_KEY_VARIABLE} is not set`,
        );
      }
    }
    const api = createSoakAdminApi(origin, adminKey);
    await setup("reading the Admin API status", () => api.status());

    const level = await levelPlayer(options.level);
    console.log(`Joining ${options.bots} bots to ${options.level} at ${origin} …`);
    let refusedJoins = 0;
    const joinErrors: string[] = [];
    for (let first = 0; first < options.bots; first += JOIN_CONCURRENCY) {
      const batch = Array.from(
        { length: Math.min(JOIN_CONCURRENCY, options.bots - first) },
        (_, offset) =>
          new SoakBot({
            index: first + offset,
            serverUrl: origin,
            level: options.level,
            prefab: level.prefab,
            seed: options.seed,
            simulation: {
              latencyMs: options.latencyMs,
              jitterMs: options.jitterMs,
              lossPercent: options.lossPercent,
            },
            fallbackSpawn: level.spawn,
          }),
      );
      const started = await Promise.allSettled(batch.map((bot) => bot.start()));
      started.forEach((result, offset) => {
        if (result.status === "fulfilled") bots.push(batch[offset]);
        else {
          refusedJoins++;
          joinErrors.push(`bot ${first + offset}: ${describe(result.reason)}`);
          batch[offset].stop();
        }
      });
    }
    if (bots.length === 0) {
      throw new SetupFailure("joining the bots", joinErrors[0] ?? "no bot joined");
    }
    const roomId = bots[0].roomId!;
    const elsewhere = bots.filter((bot) => bot.roomId !== roomId).length;
    refusedJoins += elsewhere;
    if (joinErrors.length > 0) {
      console.warn(`Refused joins:\n- ${joinErrors.slice(0, 5).join("\n- ")}`);
    }

    // The clock starts once the browser session is up (its join can take minutes on a throttled
    // phone), so the warm-up, the duration and the 25 % heap reference count from the real run.
    const clock = new SoakClock();
    const elapsedS = clock.elapsedS;
    if (options.browser !== "none") {
      browser = await setup("starting the browser session", () =>
        // Playwright loads only for a browser session.
        import("./browser_session.ts").then(({ startBrowserSession }) =>
          startBrowserSession({
            origin,
            level: options.level,
            device: options.browser as "desktop" | "mobile",
            budgets: budgets.limits.memory,
            elapsedS,
          })
        ));
    }
    clock.start();
    const startedAt = clock.startedIso;
    const sampler = new SoakSampler({
      api,
      roomId,
      botBytes: () => bots.map((bot) => bot.bytesReceived),
      elapsedS,
    });
    await setup("sampling the Room", () => sampler.sample());
    sampler.start(SAMPLE_INTERVAL_MS);

    const durationS = options.minutes * 60;
    const warmupS = warmupSecondsOf(options.minutes);
    const desync: DesyncObservation[] = [];
    let round = 0;
    const desyncTimer = setInterval(() => {
      if (elapsedS() >= warmupS) {
        desync.push(...compareBotPairs(bots, options.seed, round++, elapsedS()));
      }
    }, SAMPLE_INTERVAL_MS);
    // §16.3: live heaps (each after a full collection) at a quarter of the run and at the end;
    // the browser's reference waits up to another quarter for its Open World to settle and its
    // generated content to be applied.
    const serverLiveHeap: LiveHeap[] = [];
    const measureLiveHeaps = async (browserReadyWithinMs?: number) => {
      const atS = elapsedS();
      try {
        const process = await api.collect();
        serverLiveHeap.push({ atS, bytes: process.gcHeapBytes });
      } catch (error) {
        console.warn(`The server live heap was not measured: ${describe(error)}`);
      }
      try {
        const live = await browser?.collect({ readyWithinMs: browserReadyWithinMs });
        if (live?.readiness === "unsettled") {
          console.warn(
            `The browser's Open World had not settled at ${live.atS.toFixed(0)} s; ` +
              "its live heap reference leaves out Chunks still being built.",
          );
        } else if (live !== undefined && browserReadyWithinMs !== undefined) {
          // The walk keeps generation busy on a slow runner; the deadline then takes the
          // reference, by which time the settled world's content is applied (§16.3).
          console.log(
            `  browser heap reference at ${live.atS.toFixed(0)} s (${
              live.readiness === "ready"
                ? "generation idle"
                : "generation still busy at the deadline"
            })`,
          );
        }
      } catch (error) {
        console.warn(`The browser live heap was not measured: ${describe(error)}`);
      }
    };
    let referenceMeasured: Promise<void> = Promise.resolve();
    const referenceTimer = setTimeout(() => {
      referenceMeasured = measureLiveHeaps(liveReferenceSettleS(durationS) * 1000);
    }, liveReferenceAtS(durationS) * 1000);
    const progress = setInterval(() => {
      const last = sampler.samples.at(-1);
      console.log(
        `  ${elapsedS().toFixed(0)} s: tick p95 ${last?.tick?.p95Ms.toFixed(2) ?? "?"} ms, ` +
          `GC heap ${((last?.process.gcHeapBytes ?? 0) / 1048576).toFixed(1)} MB, ${
            last?.players ?? "?"
          } Players`,
      );
    }, 30_000);
    await new Promise((resolve) => setTimeout(resolve, durationS * 1000));
    clearInterval(desyncTimer);
    clearInterval(progress);
    clearTimeout(referenceTimer);
    await referenceMeasured;
    await sampler.stop();
    await sampler.sample().catch((error) =>
      console.warn(`The last sample failed: ${describe(error)}`)
    );
    await measureLiveHeaps();
    const browserResult = browser === null ? null : await browser.stop();
    browser = null;

    const report: SoakReport = evaluateSoak({
      config: {
        url: origin,
        bots: options.bots,
        minutes: options.minutes,
        level: options.level,
        latencyMs: options.latencyMs,
        jitterMs: options.jitterMs,
        lossPercent: options.lossPercent,
        browser: options.browser,
        seed: options.seed,
      },
      startedAt,
      durationS: elapsedS(),
      warmupS,
      samples: sampler.samples,
      serverLiveHeap,
      samplerErrors: sampler.errors,
      desync,
      connections: {
        unexpectedDisconnects: bots.reduce((sum, bot) => sum + bot.disconnects, 0),
        resumes: bots.reduce((sum, bot) => sum + bot.resumes, 0),
        refusedJoins,
        corrections: bots.reduce((sum, bot) => sum + bot.corrections, 0),
      },
      browser: browserResult,
    }, limits);
    if (options.report !== null) {
      await Deno.writeTextFile(options.report, JSON.stringify(report, null, 2) + "\n");
    }
    console.log(formatSoakSummary(report));
    if (sampler.errors.length > 0) {
      console.warn(`${sampler.errors.length} samples failed; first: ${sampler.errors[0]}`);
    }
    const failure = soakFailure(report);
    if (failure !== null) {
      console.error(failure.message);
      return 1;
    }
    return 0;
  } catch (error) {
    const setupError = error instanceof SetupFailure
      ? toolchainErrors.soakSetupFailed({ step: error.step, cause: error.cause })
      : toolchainErrors.soakSetupFailed({ step: "running the soak", cause: error });
    console.error(setupError.message);
    return 2;
  } finally {
    for (const bot of bots) bot.stop();
    if (browser !== null) await browser.stop().catch(() => {});
    if (host !== null) await host.stop();
  }
}

/** Runs `step`, turning a failure into a {@link SetupFailure} named `name`. */
async function setup<T>(name: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw new SetupFailure(name, error);
  }
}

/** The Level's player Prefab and spawn from the sandbox content (empty Prefab when the Level is elsewhere). */
async function levelPlayer(level: string): Promise<{ prefab: string; spawn: BotPosition }> {
  const levels = `${localPath(new URL("../../apps/sandbox/content/levels/", import.meta.url))}`;
  try {
    for await (const entry of Deno.readDir(levels)) {
      if (!entry.name.endsWith(".level.json")) continue;
      const document = JSON.parse(await Deno.readTextFile(`${levels}/${entry.name}`));
      if (document.id !== level) continue;
      const player = (document.entities ?? []).find((entity: { id?: string }) =>
        entity.id === "player"
      );
      const position = player?.transform?.position ?? { x: 0, y: 0, z: 0 };
      return {
        prefab: player?.$prefab ?? "",
        spawn: { x: position.x, y: position.y, z: position.z },
      };
    }
  } catch {
    // Not the sandbox, or no content here: the bots place without a Prefab.
  }
  return { prefab: "", spawn: { x: 0, y: 0, z: 0 } };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (import.meta.main) {
  let options: SoakOptions;
  try {
    options = parseSoakArgs(Deno.args);
  } catch (error) {
    console.error(
      toolchainErrors.soakSetupFailed({ step: "reading the arguments", cause: error }).message,
    );
    Deno.exit(2);
  }
  Deno.exit(await runSoak(options));
}
