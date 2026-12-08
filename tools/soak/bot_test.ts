import { assertEquals, assertRejects } from "@std/assert";
import { LOW_RINGS, ringWants, signInGuest } from "./bot.ts";
import type { SeenPosition } from "./bot.ts";
import { compareBotPairs, DESYNC_PAIRS } from "./soak_desync.ts";

Deno.test("the ring wants cover the low rings: full detail to the render ring, low beyond", () => {
  const wants = ringWants(3, -2);
  const side = 2 * LOW_RINGS.lowDetail + 1;
  assertEquals(wants.length, side * side);
  assertEquals(wants[0], { key: { x: 3, z: -2 }, detail: "full", priority: "now" });
  const at = (dx: number, dz: number) =>
    wants.find((want) => want.key.x === 3 + dx && want.key.z === -2 + dz)!;
  assertEquals(at(1, -1), { key: { x: 4, z: -3 }, detail: "full", priority: "now" });
  assertEquals(at(2, 0).detail, "full");
  assertEquals(at(2, 0).priority, "ahead");
  assertEquals(at(-3, 4).detail, "low");
  assertEquals(wants.filter((want) => want.detail === "full").length, 25);
});

Deno.test("the guest sign-in returns the access token of the tab-scoped guest", async () => {
  const requests: { url: string; body: string }[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = String(input);
    requests.push({ url, body: String(init?.body ?? "") });
    if (url.endsWith("/api/auth/guest")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            accessToken: "token-1",
            expiresIn: 900,
            account: { id: "a1", username: null, displayName: "Soak bot 1", isGuest: true },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      );
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  };
  const token = await signInGuest("http://127.0.0.1:5080", "Soak bot 1", fetchImpl);
  assertEquals(token, "token-1");
  assertEquals(requests[0].url, "http://127.0.0.1:5080/api/auth/guest");
});

Deno.test("a refused guest sign-in rejects", async () => {
  const refuse: typeof fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({ status: 429, code: "TAE8502", title: "Too many requests" }), {
        status: 429,
        headers: { "content-type": "application/problem+json" },
      }),
    );
  await assertRejects(() => signInGuest("http://127.0.0.1:5080", "Soak bot 1", refuse));
});

/** A bot stand-in: sees `seen` of every other bot and sent positions `offsetM` away from it. */
function fakeBot(index: number, offsetM: number | null, seen: SeenPosition | undefined) {
  return {
    index,
    playerNetId: 100 + index,
    seenOf: () => seen,
    nearestSent: () => offsetM,
  };
}

Deno.test("a desync round compares 8 seeded pairs of distinct bots", () => {
  const seen: SeenPosition = { serverTick: 10, serverTimeMs: 5000, x: 1, y: 0, z: 1 };
  const bots = [0, 1, 2, 3, 4].map((index) => fakeBot(index, 0.001 * index, seen));
  const round = compareBotPairs(bots, 7, 0, 70);
  assertEquals(round.length, DESYNC_PAIRS);
  for (const pair of round) {
    assertEquals(pair.observer !== pair.observed, true);
    assertEquals(pair.distanceM, 0.001 * pair.observed);
    assertEquals(pair.atS, 70);
  }
  assertEquals(compareBotPairs(bots, 7, 0, 70), round);
});

Deno.test("a bot that has not seen its partner reports no distance; one bot compares nothing", () => {
  const bots = [fakeBot(0, 0, undefined), fakeBot(1, 0, undefined)];
  assertEquals(compareBotPairs(bots, 7, 0, 70).every((pair) => pair.distanceM === null), true);
  assertEquals(compareBotPairs([fakeBot(0, 0, undefined)], 7, 0, 70), []);
});
