/**
 * The command line of `deno task probe:load` (M23 contract §8.1):
 *
 * ```text
 * deno task probe:load [--url <game url>] [--level <name>]... [--throttle-mbit 20] [--quality high]
 * ```
 *
 * - Without `--url` the probe builds the sandbox for automation and probes the four Look Target
 *   Levels (or the `--level`s given).
 * - `--url` probes a running Game (a Starter Template from `dotnet run`, or the demo) at its
 *   `--level`s; without `--level` at its start Level (the URL as given).
 * - `--throttle-mbit` is the download rate of every open (default `limits.load.throttleMbit`).
 * - `--quality` is the Quality of every open (default `high`).
 *
 * Pure; `load_probe.ts` runs what this returns.
 *
 * @module
 */

import type { QualityLevel } from "@toyart/render";

/** What the probe runs. */
export interface LoadProbeArgs {
  /** The Game URL to probe instead of the sandbox build. */
  readonly url?: string;
  /** The `?level=` names to probe; empty: the Look Targets (sandbox) or the start Level (`--url`). */
  readonly levels: readonly string[];
  /** Download rate in Mbit/s, or null for `limits.load.throttleMbit`. */
  readonly throttleMbit: number | null;
  readonly quality: QualityLevel;
}

const QUALITIES: readonly QualityLevel[] = ["low", "medium", "high", "ultra"];

const KNOWN = ["--url", "--level", "--throttle-mbit", "--quality"];

/** Every value of `flag` (`--flag value` or `--flag=value`), in order. */
function valuesOf(args: readonly string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag) {
      if (i + 1 >= args.length || args[i + 1].startsWith("--")) {
        throw new Error(`${flag} needs a value`);
      }
      values.push(args[++i]);
    } else if (args[i].startsWith(`${flag}=`)) values.push(args[i].slice(flag.length + 1));
  }
  return values;
}

/** The single value of `flag`, or undefined; more than one is an error. */
function valueOf(args: readonly string[], flag: string): string | undefined {
  const values = valuesOf(args, flag);
  if (values.length > 1) throw new Error(`${flag} is given more than once`);
  return values[0];
}

/** Parses the probe's arguments; throws with a readable message on a bad one. */
export function parseLoadProbeArgs(args: readonly string[]): LoadProbeArgs {
  for (const arg of args) {
    if (arg.startsWith("--") && !KNOWN.includes(arg.split("=")[0])) {
      throw new Error(`Unknown argument ${arg}; known: ${KNOWN.join(", ")}`);
    }
  }
  const url = valueOf(args, "--url");
  if (url !== undefined) new URL(url); // throws on a malformed URL
  const levels = valuesOf(args, "--level");
  const throttleText = valueOf(args, "--throttle-mbit");
  let throttleMbit: number | null = null;
  if (throttleText !== undefined) {
    throttleMbit = Number(throttleText);
    if (!(throttleMbit > 0)) throw new Error("--throttle-mbit must be a positive number");
  }
  const qualityText = valueOf(args, "--quality") ?? "high";
  if (!QUALITIES.includes(qualityText as QualityLevel)) {
    throw new Error(`--quality must be one of ${QUALITIES.join(", ")}`);
  }
  return { url, levels, throttleMbit, quality: qualityText as QualityLevel };
}

/**
 * The page URL of one open: `automation=1` and the Quality set, `level` when given (else the
 * Game's start Level), and `nocache=1` for a cold open (the Generation Cache bypassed); a warm
 * open drops any `nocache` of the base URL.
 */
export function loadProbeUrl(
  base: string,
  options: {
    readonly level: string | null;
    readonly quality: QualityLevel;
    readonly cold: boolean;
  },
): string {
  const url = new URL(base);
  url.searchParams.set("automation", "1");
  url.searchParams.set("quality", options.quality);
  if (options.level !== null) url.searchParams.set("level", options.level);
  if (options.cold) url.searchParams.set("nocache", "1");
  else url.searchParams.delete("nocache");
  return url.href;
}
