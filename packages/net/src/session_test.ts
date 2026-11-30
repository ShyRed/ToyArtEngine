import { assertEquals, assertNotEquals } from "@std/assert";
import { createSender, PROACTIVE_REFRESH_MS } from "./http_client.ts";
import { createSession, type SessionTimers } from "./session.ts";
import { createFakeServer } from "./testing/fake_server.ts";

/** Timers the test fires by hand. */
function manualTimers() {
  const pending = new Map<number, { callback: () => void; delayMs: number }>();
  let next = 0;
  const timers: SessionTimers = {
    set(callback, delayMs) {
      next += 1;
      pending.set(next, { callback, delayMs });
      return next;
    },
    clear: (handle) => void pending.delete(handle as number),
  };
  /** Fires the one pending timer, as a real timer would. */
  const fireOnly = () => {
    assertEquals(pending.size, 1);
    const [[handle, timer]] = [...pending];
    pending.delete(handle);
    timer.callback();
  };
  return { timers, pending, fireOnly };
}

/** A session of a fake server signed in as a guest, with manual timers. */
async function signedInSession(accessTokenLifetimeSeconds = 900) {
  const server = createFakeServer({ accessTokenLifetimeSeconds });
  const send = createSender(server.url, server.fetch);
  const { timers, pending, fireOnly } = manualTimers();
  const session = createSession(send, server.url, Date.now, timers);
  session.signIn((await send("POST", "/api/auth/guest", { json: {} })).body);
  return { server, session, pending, fireOnly };
}

Deno.test("the session refreshes its token 60 s before it expires", async () => {
  const { server, session, pending, fireOnly } = await signedInSession();
  assertEquals([...pending.values()].map((timer) => timer.delayMs), [
    900_000 - PROACTIVE_REFRESH_MS,
  ]);
  const before = session.token();
  fireOnly();
  await session.refreshAccount(); // joins the in-flight refresh the timer started
  assertEquals(server.requestsTo("/api/auth/refresh").length, 1);
  assertNotEquals(session.token(), before);
  // The new token schedules the next refresh.
  assertEquals(pending.size, 1);
});

Deno.test("signOut and dispose stop the refresh timer", async () => {
  const first = await signedInSession();
  first.session.signOut();
  assertEquals(first.pending.size, 0);
  const second = await signedInSession();
  second.session.dispose();
  assertEquals(second.pending.size, 0);
});

Deno.test("a token living at most 60 s schedules no refresh", async () => {
  const { pending } = await signedInSession(30);
  assertEquals(pending.size, 0);
});
