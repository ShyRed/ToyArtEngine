/**
 * Logs a caught error at error level and keeps its TAE code: a `ToyArtError` is passed to the
 * Logger as it is (so `captureLogs` and the dev overlay see the code); anything else is logged as
 * text. Used where music requests and Music Zones fail without throwing at the Game (M15 contract §9.2, §13).
 *
 * @module
 */

import { isToyArtError, type Logger } from "@toyart/core";

/** Logs `error` at error level, keeping a `ToyArtError`'s code. */
export function logCaught(log: Logger, error: unknown): void {
  if (isToyArtError(error)) log.error(error);
  else log.error(error instanceof Error ? error.message : String(error));
}
