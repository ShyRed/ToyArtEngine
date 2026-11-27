/**
 * Category loggers with per-category levels and pluggable sinks (DEV-11).
 *
 * The logger state is process-wide: levels are configuration, and tests use {@link captureLogs}.
 *
 * @module
 */

import { type ErrorCode, ToyArtError } from "../errors/toyart_error.ts";

/** Severity of a log record; "off" as a level silences a category. */
export type LogLevel = "debug" | "info" | "warn" | "error" | "off";

/** One log record as sinks receive it. */
export interface LogRecord {
  /** performance.now() where available, otherwise Date.now(). */
  readonly time: number;
  readonly level: Exclude<LogLevel, "off">;
  readonly category: string;
  readonly message: string;
  readonly code?: ErrorCode;
  readonly data?: unknown;
}

/** Category logger. Pass data as the 2nd argument instead of building strings, so disabled levels cost nothing. */
export interface Logger {
  readonly category: string;
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  /** A ToyArtError logs its full message with its code. */
  warn(message: string | ToyArtError, data?: unknown): void;
  error(message: string | ToyArtError, data?: unknown): void;
  /** Guard for expensive messages in hot paths. */
  enabled(level: Exclude<LogLevel, "off">): boolean;
}

/** Category name whose level applies to every category without its own level. */
const ANY_CATEGORY = "*";
const DEFAULT_LEVEL: LogLevel = "info";
const LEVEL_RANK: Readonly<Record<LogLevel, number>> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  off: 4,
};

const levels = new Map<string, LogLevel>([[ANY_CATEGORY, DEFAULT_LEVEL]]);
const loggers = new Map<string, Logger>();
const sinks = new Set<(record: LogRecord) => void>([consoleSink]);
/** Number of captureLogs() calls not yet disposed; the console sink is quiet while it is > 0. */
let activeCaptures = 0;

/** Cached per category. Engine categories: "core", "events", "render", "input", "style", "animation", "engine", "game", "level"; Plugins use their name. */
export function getLogger(category: string): Logger {
  let logger = loggers.get(category);
  if (logger === undefined) {
    logger = createLogger(category);
    loggers.set(category, logger);
  }
  return logger;
}

/** Exact category or "*". Default "info". */
export function setLogLevel(category: string, level: LogLevel): void {
  if (!(level in LEVEL_RANK)) {
    throw new TypeError(
      `setLogLevel("${category}", "${String(level)}"): the level must be one of ${
        Object.keys(LEVEL_RANK).join(", ")
      }.`,
    );
  }
  levels.set(category, level);
}

/** Receive every record at or above its category level (console sink is installed by default). */
export function addLogSink(sink: (record: LogRecord) => void): () => void {
  sinks.add(sink);
  return () => {
    sinks.delete(sink);
  };
}

/**
 * Tests: collect records until disposed. While at least one capture is active the default console
 * sink stays quiet, so expected warnings do not clutter test output (other sinks still receive them).
 */
export function captureLogs(): { readonly records: readonly LogRecord[]; dispose(): void } {
  const records: LogRecord[] = [];
  const removeSink = addLogSink((record) => records.push(record));
  activeCaptures++;
  let disposed = false;
  return {
    records,
    dispose() {
      if (disposed) return;
      disposed = true;
      activeCaptures--;
      removeSink();
    },
  };
}

function createLogger(category: string): Logger {
  const enabled = (level: Exclude<LogLevel, "off">) =>
    LEVEL_RANK[level] >= LEVEL_RANK[thresholdOf(category)];
  const write = (
    level: Exclude<LogLevel, "off">,
    message: string | ToyArtError,
    data: unknown,
  ) => {
    if (!enabled(level)) return;
    emit(buildRecord(level, category, message, data));
  };
  return {
    category,
    debug: (message, data) => write("debug", message, data),
    info: (message, data) => write("info", message, data),
    warn: (message, data) => write("warn", message, data),
    error: (message, data) => write("error", message, data),
    enabled,
  };
}

function thresholdOf(category: string): LogLevel {
  return levels.get(category) ?? levels.get(ANY_CATEGORY) ?? DEFAULT_LEVEL;
}

function buildRecord(
  level: Exclude<LogLevel, "off">,
  category: string,
  message: string | ToyArtError,
  data: unknown,
): LogRecord {
  const time = now();
  if (message instanceof ToyArtError) {
    return {
      time,
      level,
      category,
      message: message.message,
      code: message.code,
      data: data === undefined ? message.details : data,
    };
  }
  return data === undefined ? { time, level, category, message } : {
    time,
    level,
    category,
    message,
    data,
  };
}

function emit(record: LogRecord): void {
  // Copy first: a sink may remove itself (captureLogs().dispose()) while records are delivered.
  for (const sink of [...sinks]) {
    try {
      sink(record);
    } catch (error) {
      // A broken sink must never break the caller; report it once through the console.
      console.error("ToyArtEngine log sink failed:", error);
    }
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** The default sink: `[category] message` on the matching console method. */
function consoleSink(record: LogRecord): void {
  if (activeCaptures > 0) return;
  const text = `[${record.category}] ${record.message}`;
  const method = record.level === "debug"
    ? console.debug
    : record.level === "info"
    ? console.info
    : record.level === "warn"
    ? console.warn
    : console.error;
  if (record.data === undefined || record.code !== undefined) method(text);
  else method(text, record.data);
}
