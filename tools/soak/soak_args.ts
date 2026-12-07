/**
 * The arguments of `deno task soak` (M18 contract §16.1):
 *
 * ```text
 * deno task soak [--url <server>] [--bots 64] [--minutes 30] [--level <Level Asset ID>]
 *                [--latency 60] [--jitter 20] [--loss 1] [--browser none|desktop|mobile]
 *                [--seed 7] [--report <file.json>]
 * ```
 *
 * @module
 */

/** Where the browser session runs (§16.3). */
export type SoakBrowser = "none" | "desktop" | "mobile";

/** The parsed options of a soak run. */
export interface SoakOptions {
  /** A running server's origin; null starts the DevHost. */
  readonly url: string | null;
  readonly bots: number;
  readonly minutes: number;
  readonly level: string;
  readonly latencyMs: number;
  readonly jitterMs: number;
  readonly lossPercent: number;
  readonly browser: SoakBrowser;
  readonly seed: number;
  /** Where the JSON report goes; null writes none. */
  readonly report: string | null;
}

/** The defaults of §16.1. */
export const SOAK_DEFAULTS: SoakOptions = {
  url: null,
  bots: 64,
  minutes: 30,
  level: "level.open-world",
  latencyMs: 60,
  jitterMs: 20,
  lossPercent: 1,
  browser: "none",
  seed: 7,
  report: null,
};

/** The most bots one soak process runs. */
export const MAX_SOAK_BOTS = 256;

/** Parses the command line; throws an Error naming the bad argument. */
export function parseSoakArgs(args: readonly string[]): SoakOptions {
  const options: { -readonly [K in keyof SoakOptions]: SoakOptions[K] } = { ...SOAK_DEFAULTS };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const [flag, inline] = arg.includes("=") ? arg.split(/=(.*)/s, 2) : [arg, undefined];
    const value = () => {
      const found = inline ?? args[++index];
      if (found === undefined || found === "") throw new Error(`${flag} needs a value`);
      return found;
    };
    switch (flag) {
      case "--url": {
        const url = value();
        if (!/^https?:\/\//.test(url)) {
          throw new Error(`--url must be an http(s) origin, got "${url}"`);
        }
        options.url = url.replace(/\/+$/, "");
        break;
      }
      case "--bots":
        options.bots = integer(flag, value(), 1, MAX_SOAK_BOTS);
        break;
      case "--minutes":
        options.minutes = number(flag, value(), 0.1, 24 * 60);
        break;
      case "--level":
        options.level = value();
        break;
      case "--latency":
        options.latencyMs = number(flag, value(), 0, 5000);
        break;
      case "--jitter":
        options.jitterMs = number(flag, value(), 0, 5000);
        break;
      case "--loss":
        options.lossPercent = number(flag, value(), 0, 100);
        break;
      case "--browser": {
        const browser = value();
        if (browser !== "none" && browser !== "desktop" && browser !== "mobile") {
          throw new Error(`--browser must be none, desktop or mobile, got "${browser}"`);
        }
        options.browser = browser;
        break;
      }
      case "--seed":
        options.seed = integer(flag, value(), 0, 0xffffffff);
        break;
      case "--report":
        options.report = value();
        break;
      default:
        throw new Error(`unknown argument "${arg}"`);
    }
  }
  return options;
}

function number(flag: string, text: string, min: number, max: number): number {
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${flag} must be a number from ${min} to ${max}, got "${text}"`);
  }
  return parsed;
}

function integer(flag: string, text: string, min: number, max: number): number {
  const parsed = number(flag, text, min, max);
  if (!Number.isInteger(parsed)) throw new Error(`${flag} must be a whole number, got "${text}"`);
  return parsed;
}

/** The warm-up before the checks: 60 s, or half the run when the run is shorter than 2 minutes. */
export function warmupSecondsOf(minutes: number, warmupS = 60): number {
  return Math.min(warmupS, (minutes * 60) / 2);
}
