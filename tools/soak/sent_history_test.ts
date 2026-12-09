import { assertEquals } from "@std/assert";
import { SENT_HISTORY_MS, SentHistory } from "./sent_history.ts";

/** Ms between two sent positions at 20 Hz. */
const SEND_INTERVAL_MS = 50;
/** Bot walking speed, m/s. */
const SPEED_MPS = 3;

/** A history of a bot walking along +x from t = 0 to `untilMs`, one position per send. */
function walked(untilMs: number): SentHistory {
  const history = new SentHistory();
  for (let t = 0; t <= untilMs; t += SEND_INTERVAL_MS) {
    history.record({ serverTimeMs: t, x: (t / 1000) * SPEED_MPS, y: 0, z: 0 });
  }
  return history;
}

Deno.test("a position the bot sent within the window is found at distance 0", () => {
  const history = walked(10_000);
  const seen = { x: 15, y: 0, z: 0 }; // sent at 5000 ms
  assertEquals(history.nearest(seen, 5_100, 3_000, 500), 0);
});

Deno.test("a position the bot never sent is a distance; a window it sent nothing in is null", () => {
  const history = walked(10_000);
  assertEquals(history.nearest({ x: 15, y: 0.5, z: 0 }, 5_100, 3_000, 500), 0.5);
  assertEquals(history.nearest({ x: 15, y: 0, z: 0 }, 20_000, 3_000, 500), null, "none sent then");
});

Deno.test("a window that reaches back past the dropped history is not judged", () => {
  // A stale sighting: another bot last saw this one at 5000 ms (it left that bot's interest), and
  // the round compares it ~30 s later, when the history no longer holds the position seen but
  // still holds later ones. Comparing against those would report a desync of the walk between.
  const seenAtMs = 5_000;
  const history = walked(seenAtMs + SENT_HISTORY_MS + 300);
  assertEquals(history.nearest({ x: 15, y: 0, z: 0 }, seenAtMs, 3_000, 500), null);
});

Deno.test("nothing dropped yet: a window before the first send is judged", () => {
  const history = walked(1_000);
  assertEquals(history.nearest({ x: 0, y: 0, z: 0 }, 200, 3_000, 500), 0);
});
