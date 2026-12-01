import { assertEquals, assertRejects } from "@std/assert";
import { createNetAuth } from "./auth.ts";
import { createHttpClient, createSender } from "./http_client.ts";
import { createSession, type SessionTimers } from "./session.ts";
import { createFakeServer } from "./testing/fake_server.ts";

/** Auth over a fake server with timers that never fire on their own. */
function setup() {
  const server = createFakeServer();
  const send = createSender(server.url, server.fetch);
  const pending = new Set<number>();
  let next = 0;
  const timers: SessionTimers = {
    set: () => {
      pending.add(++next);
      return next;
    },
    clear: (handle) => void pending.delete(handle as number),
  };
  const session = createSession(send, server.url, Date.now, timers);
  const http = createHttpClient(send, session);
  const auth = createNetAuth(send, http, session);
  return { server, session, http, auth, pending };
}

Deno.test("guest({ persistent: false }) sends persistent false and schedules no refresh", async () => {
  const { server, session, auth, pending } = setup();
  const account = await auth.guest({ persistent: false, displayName: "Tab" });
  assertEquals(account.guest, true);
  const [request] = server.requestsTo("/api/auth/guest");
  assertEquals(JSON.parse(request.body ?? ""), { displayName: "Tab", persistent: false });
  assertEquals(session.refreshable, false);
  assertEquals(pending.size, 0);
});

Deno.test("a tab-scoped guest never calls the refresh route", async () => {
  const { server, session, http, auth } = setup();
  await auth.guest({ persistent: false });
  assertEquals(await session.refresh(), false);
  server.expireAccessTokens();
  // A 401 would normally refresh through the cookie (which may belong to another tab's Account).
  await assertRejects(() => http.request("GET", "/api/account"), Error, "TAE8606");
  assertEquals(server.requestsTo("/api/auth/refresh").length, 0);
});

Deno.test("the default guest body is unchanged and the session refreshes as before", async () => {
  const { server, session, auth, pending } = setup();
  await auth.guest();
  const [request] = server.requestsTo("/api/auth/guest");
  assertEquals(JSON.parse(request.body ?? ""), {});
  assertEquals(session.refreshable, true);
  assertEquals(pending.size, 1);
  assertEquals(await session.refresh(), true);
});

Deno.test("a later persistent sign-in makes the session refreshable again", async () => {
  const { session, auth } = setup();
  await auth.guest({ persistent: false });
  await auth.guest({ persistent: true });
  assertEquals(session.refreshable, true);
  session.signOut();
  assertEquals(session.refreshable, true);
});
