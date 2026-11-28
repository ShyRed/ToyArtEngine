/**
 * The log records a Game keeps for automation (§8.5): a ring buffer of the latest 500 records and the
 * list of coded warnings and errors since `createGame`.
 *
 * Internal module.
 *
 * @module
 */

import { addLogSink, type LogRecord, type ToyArtError } from "@toyart/core";

/** Size of the record ring buffer. */
export const LOG_BUFFER_SIZE = 500;
/** At most this many entries are kept in the error list (the oldest are dropped). */
export const ERROR_LIST_LIMIT = 500;

/** One entry of `__toyart.errors()`. */
export interface AutomationErrorEntry {
  readonly code: string;
  readonly level: "warn" | "error";
  readonly message: string;
  readonly details: Record<string, unknown>;
}

/** Collects log records from the moment it is created until `dispose()`. */
export interface LogBook {
  /** Oldest first, copies. */
  records(): LogRecord[];
  /** Oldest first, copies. */
  errors(): AutomationErrorEntry[];
  /** Record a ToyArtError thrown by an automation method. */
  recordThrown(error: ToyArtError): void;
  /** How many warn/error records with `code` were logged since creation (never capped). */
  codeCount(code: string): number;
  dispose(): void;
}

/** Start collecting. The logger is process-wide, so a book sees every Game's records. */
export function createLogBook(): LogBook {
  const ring: (LogRecord | undefined)[] = new Array(LOG_BUFFER_SIZE);
  let next = 0;
  let count = 0;
  const errors: AutomationErrorEntry[] = [];
  const codeCounts = new Map<string, number>();

  const pushError = (entry: AutomationErrorEntry) => {
    errors.push(entry);
    if (errors.length > ERROR_LIST_LIMIT) errors.shift();
  };

  const removeSink = addLogSink((record) => {
    // Copied when stored: `data` may point at live Component objects, and logs() must show the
    // values at the time of the call (and must not keep despawned Entities' data reachable).
    ring[next] = toJson(record) as LogRecord;
    next = (next + 1) % LOG_BUFFER_SIZE;
    count = Math.min(count + 1, LOG_BUFFER_SIZE);
    if ((record.level === "warn" || record.level === "error") && record.code !== undefined) {
      codeCounts.set(record.code, (codeCounts.get(record.code) ?? 0) + 1);
      pushError({
        code: record.code,
        level: record.level,
        message: record.message,
        details: detailsOf(record.data),
      });
    }
  });

  return {
    records() {
      const out: LogRecord[] = [];
      const start = (next - count + LOG_BUFFER_SIZE) % LOG_BUFFER_SIZE;
      for (let i = 0; i < count; i++) {
        const record = ring[(start + i) % LOG_BUFFER_SIZE];
        if (record !== undefined) out.push(structuredClone(record));
      }
      return out;
    },
    errors() {
      return errors.map((entry) => toJson(entry) as AutomationErrorEntry);
    },
    recordThrown(error) {
      pushError({
        code: error.code,
        level: "error",
        message: error.message,
        details: toJson(error.details) as Record<string, unknown>,
      });
    },
    codeCount(code) {
      return codeCounts.get(code) ?? 0;
    },
    dispose: removeSink,
  };
}

/** A record's data as a details object (ToyArtErrors log their details as data). */
function detailsOf(data: unknown): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return {};
  return toJson(data) as Record<string, unknown>;
}

/** A JSON copy; values JSON cannot hold become strings or disappear, never throw. */
function toJson(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value) ?? "null");
  } catch {
    return String(value);
  }
}
