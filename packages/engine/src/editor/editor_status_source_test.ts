/**
 * `EditorHost.status` (M22 §8.2): fps is the 1 s mean of the renderer's fps, the Quality and the
 * connection come from the renderer and `game.room` (RTT only while online), and the jobs are the
 * Work Queues with pending items.
 */

import { assertEquals } from "@std/assert";
import type { RealtimeStatus } from "@toyart/net";
import {
  connectionState,
  createEditorStatusSource,
  type StatusSourceGame,
} from "./editor_status_source.ts";

/** A Game stand-in whose values the test changes. */
function fakeGame() {
  const state = {
    fps: 60,
    quality: "high",
    status: "offline" as RealtimeStatus | "offline",
    rttMs: Number.NaN,
    pending: { "texture-bakes": 0, "toy-figures": 0 } as Record<string, number>,
  };
  const game: StatusSourceGame = {
    renderer: {
      get quality() {
        return state.quality;
      },
      stats: {
        get fps() {
          return state.fps;
        },
      },
    },
    room: {
      get status() {
        return state.status;
      },
      get realtime() {
        return state.status === "offline" ? null : { clock: { rttMs: state.rttMs } };
      },
    },
    work: {
      list: () =>
        Object.keys(state.pending).map((name) => ({
          name,
          pending: () => state.pending[name],
          completed: () => 0,
          whenIdle: () => Promise.resolve(),
        })),
    },
  };
  return { state, game };
}

Deno.test("fps is the mean of the last second of calls", () => {
  const { state, game } = fakeGame();
  let now = 0;
  const status = createEditorStatusSource(game, () => now);
  assertEquals(status.fps(), 60);
  now = 500;
  state.fps = 30;
  assertEquals(status.fps(), 45);
  now = 1600; // the 0 ms sample left the window, the 500 ms one too
  state.fps = 20;
  assertEquals(status.fps(), 20);
});

Deno.test("quality, connection and jobs read the Game", () => {
  const { state, game } = fakeGame();
  const status = createEditorStatusSource(game, () => 0);
  assertEquals(status.quality(), "high");
  state.quality = "low";
  assertEquals(status.quality(), "low");

  assertEquals(status.connection(), { state: "offline" });
  state.status = "connecting";
  assertEquals(status.connection(), { state: "connecting" });
  state.status = "connected";
  assertEquals(status.connection(), { state: "online" }, "no RTT before the first Pong");
  state.rttMs = 42;
  assertEquals(status.connection(), { state: "online", rttMs: 42 });

  assertEquals(status.jobs(), []);
  state.pending["toy-figures"] = 2;
  assertEquals(status.jobs(), [{ name: "toy-figures", pending: 2 }]);
});

Deno.test("room statuses map to offline, connecting and online", () => {
  assertEquals(
    (["offline", "idle", "connecting", "connected", "reconnecting", "closed"] as const).map(
      connectionState,
    ),
    ["offline", "offline", "connecting", "online", "connecting", "offline"],
  );
});
