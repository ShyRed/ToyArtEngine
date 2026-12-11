/**
 * The command line of `deno task probe:fps` (M03 §16.1, M18 contract §4.4):
 *
 * ```text
 * deno task probe:fps [--case <name>|all] [--url <game url>] [--mobile | --ultra] [--bots <n>]
 *                     [--seconds <n>] [--pop-screens]
 * ```
 *
 * - `--case` picks sandbox probe cases (`probe_cases.ts`); ignored with `--url`.
 * - `--url` probes any running Game (a Starter Template from `dotnet run`) instead of the
 *   sandbox build; the probe adds `automation=1`, `quality=high` and `profile=1` unless the URL
 *   sets them.
 * - `--mobile` emulates the phone (390 × 844, touch, device scale 3, 4× CPU throttle) at
 *   `quality=low`, over a 60 s window by default (M23 §7.4).
 * - `--ultra` (M21 §18.3) measures at `quality=ultra` and records the frame time with no pass mark
 *   (`ultra` has no frame budget); not with `--mobile`.
 * - `--bots <n>` starts n Soak Bots in the Game's Open World first; needs `--url`.
 * - `--seconds` is the measuring window after the warm-up (default 10, 60 with `--mobile`). The
 *   warm-up ends when the Game is ready and `__toyart.settle()` resolved (M23 §7.1); every Frame of
 *   the window counts, and any Long Frame (over `limits.frame.longFrameMs`) fails with TAE9734.
 * - `--pop-screens` closes every open Screen (`__toyart.popScreen()`) once the Game is ready, so a
 *   Game whose title Screen holds Ticks (and so runs at the 30 fps paused rate) is measured in play.
 *
 * Pure; `fps_probe.ts` runs what this returns.
 *
 * @module
 */

import { type ProbeCase, selectProbeCases } from "./probe_cases.ts";

/** What the probe runs. */
export interface ProbeArgs {
  /** The sandbox cases (empty with `--url`). */
  readonly cases: readonly ProbeCase[];
  /** The Game URL to probe instead of the sandbox. */
  readonly url?: string;
  readonly mobile: boolean;
  /** `--ultra`: measure at `quality=ultra`, record without a pass mark (M21 §18.3). */
  readonly ultra: boolean;
  /** Soak Bots to start before measuring (0: none). */
  readonly bots: number;
  /** Measuring window in seconds. */
  readonly seconds: number;
  /** `--pop-screens`: close the open Screens (a title) before measuring. */
  readonly popScreens: boolean;
}

/** Default measuring window (§4.4). */
export const DEFAULT_PROBE_SECONDS = 10;

/** Default measuring window of `--mobile` (M23 §7.4): long enough to catch rare Long Frames. */
export const DEFAULT_MOBILE_PROBE_SECONDS = 60;

/** The value after `flag` (`--flag value` or `--flag=value`), or undefined. */
function valueOf(args: readonly string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag) {
      if (i + 1 >= args.length) throw new Error(`${flag} needs a value`);
      return args[i + 1];
    }
    if (args[i].startsWith(`${flag}=`)) return args[i].slice(flag.length + 1);
  }
  return undefined;
}

/** A positive integer flag value. */
function positiveInteger(text: string, flag: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${flag} must be a whole number`);
  return value;
}

/** Parses the probe's arguments; throws with a readable message on a bad combination. */
export function parseProbeArgs(args: readonly string[]): ProbeArgs {
  const known = ["--case", "--url", "--mobile", "--ultra", "--bots", "--seconds", "--pop-screens"];
  for (const arg of args) {
    if (arg.startsWith("--") && !known.includes(arg.split("=")[0])) {
      throw new Error(`Unknown argument ${arg}; known: ${known.join(", ")}`);
    }
  }
  const url = valueOf(args, "--url");
  const botsText = valueOf(args, "--bots");
  const bots = botsText === undefined ? 0 : positiveInteger(botsText, "--bots");
  if (bots > 0 && url === undefined) {
    throw new Error("--bots needs --url of a Game whose start Level is an Open World");
  }
  const mobile = args.includes("--mobile");
  const secondsText = valueOf(args, "--seconds");
  const seconds = secondsText === undefined
    ? mobile ? DEFAULT_MOBILE_PROBE_SECONDS : DEFAULT_PROBE_SECONDS
    : positiveInteger(secondsText, "--seconds");
  if (seconds < 1) throw new Error("--seconds must be at least 1");
  if (url !== undefined) new URL(url); // throws on a malformed URL
  const ultra = args.includes("--ultra");
  if (mobile && ultra) throw new Error("--ultra and --mobile exclude each other");
  return {
    cases: url === undefined ? selectProbeCases(args) : [],
    url,
    mobile,
    ultra,
    bots,
    seconds,
    popScreens: args.includes("--pop-screens"),
  };
}

/**
 * The page URL of a `--url` probe: `automation=1`, `quality` (`high`, `low` with `--mobile`,
 * `ultra` with `--ultra`) and `profile=1` added unless the URL already sets them.
 */
export function probeUrl(url: string, mobile: boolean, ultra = false): string {
  const parsed = new URL(url);
  const defaults: Record<string, string> = {
    automation: "1",
    quality: mobile ? "low" : ultra ? "ultra" : "high",
    profile: "1",
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (!parsed.searchParams.has(key)) parsed.searchParams.set(key, value);
  }
  return parsed.href;
}

/** A sandbox case's query for `--mobile` (`quality=low`) or `--ultra`, and with `profile=1`. */
export function caseQuery(query: string, mobile: boolean, ultra = false): string {
  const params = new URLSearchParams(query);
  if (mobile) params.set("quality", "low");
  if (ultra) params.set("quality", "ultra");
  if (!params.has("profile")) params.set("profile", "1");
  return params.toString();
}
