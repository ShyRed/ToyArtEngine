/**
 * `@toyart/net/testing` (M24 §2.2, QA-25): the in-memory fakes of the Game server for tests. One
 * fake clock (`createFakeRealtimeClock`) drives the fake realtime server
 * (`createFakeRealtimeServer`: handshake, Rooms, Snapshots on `tick()`, ownership, Game Actions,
 * Edit ops, Critical Data, Open World Chunks) and every client wired to it;
 * `createFakeRealtimeRig` bundles the three. `createFakeServer` fakes the HTTP API (guest
 * sign-in, sessions, account settings, Project documents).
 *
 * Tests only: no eager module imports this entry, and `check:bundle` fails a production chunk
 * that contains it ({@link NET_TESTING_MARKER}). The files stay in `src/testing/`; this entry is
 * the public door.
 *
 * @module
 */

export {
  createFakeRealtimeClock,
  FAKE_WALL_START_MS,
  type FakeRealtimeClock,
  type FakeRealtimeClockOptions,
  settle as settleFakeRealtime,
} from "./src/testing/fake_realtime_clock.ts";
export {
  createFakeRealtimeServer,
  FakeAuthority,
  type FakeConnection,
  FakeCritical,
  type FakeCriticalDataOptions,
  type FakeCriticalParamsHandler,
  type FakeEntity,
  type FakeEntityMessageVerdict,
  type FakeGameActionAnswer,
  type FakeGameActionHandler,
  type FakeNetworked,
  FakeOpenWorld,
  type FakeOpenWorldChunk,
  type FakeOpenWorldOptions,
  type FakePlayer,
  type FakeRealtimeServer,
  type FakeRealtimeServerOptions,
  FakeRoom,
  type FakeValidator,
} from "./src/testing/fake_realtime_server.ts";
export {
  createFakeRealtimeRig,
  FAKE_REALTIME_URL,
  type FakeRealtimeRig,
} from "./src/testing/fake_realtime_rig.ts";
export {
  createFakeServer,
  type FakeBrowser,
  type FakeInterceptor,
  type FakeRequest,
  type FakeServer,
  type FakeServerOptions,
} from "./src/testing/fake_server.ts";
export { FakeServerSocket, FakeWebSocket, READY_STATE } from "./src/testing/fake_websocket.ts";
export {
  collectResultBytes,
  TestBump,
  type TestBumpMessage,
  TestCollect,
  type TestCollectRequest,
  type TestCollectResult,
  TestScored,
  type TestScoredEvent,
} from "./src/testing/fake_game_protocol.ts";
export { NET_TESTING_MARKER } from "./src/testing/net_testing_marker.ts";
export { netTransformAt } from "./src/testing/fake_transforms.ts";
