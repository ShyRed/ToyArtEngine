/**
 * A ready test setup for realtime code: one fake clock, one fake realtime server reading it, and
 * clients wired to both (`webSocket`, `now`, `wallClock`, `timers`, an Access Token). Used by the
 * realtime client's tests and usable by replication and engine tests.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import { createRealtimeClient } from "../realtime/realtime_client.ts";
import type { RealtimeClient, RealtimeClientOptions } from "../realtime/realtime_types.ts";
import { createFakeRealtimeClock, type FakeRealtimeClock } from "./fake_realtime_clock.ts";
import {
  createFakeRealtimeServer,
  type FakeRealtimeServer,
  type FakeRealtimeServerOptions,
} from "./fake_realtime_server.ts";

/** The server URL fake clients use. */
export const FAKE_REALTIME_URL = "http://localhost:5080";

/** A fake clock, a fake server and a client factory. */
export interface FakeRealtimeRig {
  readonly clock: FakeRealtimeClock;
  readonly server: FakeRealtimeServer;
  /** A client of the fake server; `accessToken` defaults to a fresh token per client. */
  client(options?: Partial<RealtimeClientOptions>): RealtimeClient;
  /** A client that already completed its handshake. */
  connected(options?: Partial<RealtimeClientOptions>): Promise<RealtimeClient>;
}

/** Creates the rig; `server` options are passed to `createFakeRealtimeServer` (with the clock). */
export function createFakeRealtimeRig(server: FakeRealtimeServerOptions = {}): FakeRealtimeRig {
  const clock = createFakeRealtimeClock();
  const fake = createFakeRealtimeServer({ clock, ...server });
  let clients = 0;
  const client = (options: Partial<RealtimeClientOptions> = {}) => {
    clients += 1;
    const token = `token-${clients}`;
    return createRealtimeClient({
      serverUrl: FAKE_REALTIME_URL,
      accessToken: () => token,
      webSocket: fake.webSocket,
      now: clock.now,
      wallClock: clock.wallClock,
      timers: clock.timers,
      ...options,
    });
  };
  return {
    clock,
    server: fake,
    client,
    async connected(options) {
      const created = client(options);
      const welcome = created.connect();
      await clock.advance(0);
      await welcome;
      return created;
    },
  };
}
