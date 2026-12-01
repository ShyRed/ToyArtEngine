/**
 * Placeholders of the M10 realtime client surface (contract §12.2) until the client side of Game
 * Actions, events, Entity messages and ownership lands: every call fails with a plain "not
 * implemented" error. Shared by the real client and the replication tests' fake client.
 *
 * @module
 */

/** The error every placeholder throws or rejects with. */
export function notImplemented(site: string): Error {
  return new Error(`${site} is not implemented yet (M10 client side).`);
}
