import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { createNetClient } from "./net_client.ts";
import { createFakeServer, type FakeServer } from "./testing/fake_server.ts";

/** A signed-in guest client of `server`. */
async function signedIn(server: FakeServer) {
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  return client;
}

Deno.test("requests carry the access token in the Authorization header only", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  await client.http.request("GET", "/api/account");
  const request = server.requestsTo("/api/account")[0];
  assert(request.headers["authorization"]?.startsWith("Bearer tae1."));
  assert(!request.url.includes("tae1."));
});

Deno.test("a 401 TAE8606 refreshes once and retries once", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  server.expireAccessTokens();
  const response = await client.http.request<{ id: string }>("GET", "/api/account");
  assertEquals(response.status, 200);
  assertEquals(response.body?.id, client.auth.account?.id);
  assertEquals(server.requestsTo("/api/auth/refresh").length, 1);
  assertEquals(server.requestsTo("/api/account").length, 2);
});

Deno.test("a second 401 after the refresh is thrown, not retried again", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  // Every account request answers 401 TAE8606, also after the refresh.
  server.intercept = (request) =>
    request.path === "/api/account"
      ? new Response(JSON.stringify({ code: "TAE8606", title: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/problem+json" },
      })
      : undefined;
  const error = await assertRejects(() => client.http.request("GET", "/api/account"));
  assert(isToyArtError(error, "TAE8002"));
  assertEquals(error.details.code, "TAE8606");
  assertEquals(server.requestsTo("/api/auth/refresh").length, 1);
  assertEquals(server.requestsTo("/api/account").length, 2);
});

Deno.test("concurrent 401s share one in-flight refresh", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  server.expireAccessTokens();
  const answers = await Promise.all(
    [1, 2, 3, 4].map(() => client.http.request("GET", "/api/account")),
  );
  assertEquals(answers.map((answer) => answer.status), [200, 200, 200, 200]);
  assertEquals(server.requestsTo("/api/auth/refresh").length, 1);
});

Deno.test("a token expiring within 60 s is refreshed before the request", async () => {
  const server = createFakeServer({ accessTokenLifetimeSeconds: 30 });
  const client = await signedIn(server);
  await client.http.request("GET", "/api/account");
  const paths = server.requests.map((request) => request.path);
  assertEquals(paths, ["/api/auth/guest", "/api/auth/refresh", "/api/account"]);
  assertEquals(server.requestsTo("/api/auth/refresh")[0].headers["x-toyart-csrf"], "1");
});

Deno.test("problem answers throw TAE8002 with status, code, title and problems", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  const error = await assertRejects(() =>
    client.http.request("PUT", "/api/account/settings", { json: { type: "options" } })
  );
  assert(isToyArtError(error, "TAE8002"));
  assertEquals(error.details.status, 422);
  assertEquals(error.details.code, "TAE8610");
  assertEquals(error.details.title, "Invalid account settings");
  assertEquals(error.problems, [{ path: "", message: 'type is not "settings"' }]);
});

Deno.test("HTML, a 404 without a problem body and a network failure throw TAE8001", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const answers: (() => Response | Promise<Response>)[] = [
    () =>
      new Response("<!doctype html><title>Vite</title>", {
        headers: { "Content-Type": "text/html" },
      }),
    () => new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain" } }),
    () => new Response("{not json", { headers: { "Content-Type": "application/json" } }),
    () => Promise.reject(new TypeError("connection refused")),
  ];
  for (const answer of answers) {
    server.intercept = answer;
    const error = await assertRejects(() => client.http.request("GET", "/api/account"));
    assert(isToyArtError(error, "TAE8001"), String(error));
    assertEquals(error.details.serverUrl, server.url);
  }
});

Deno.test("an aborted request rejects with the abort, not TAE8001", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const controller = new AbortController();
  controller.abort();
  server.intercept = () => Promise.reject(new DOMException("aborted", "AbortError"));
  const error = await assertRejects(() =>
    client.http.request("GET", "/api/account", { signal: controller.signal })
  );
  assert(!isToyArtError(error));
});

Deno.test("a rejected refresh signs out locally with one TAE8005 warning", async () => {
  const logs = captureLogs();
  try {
    const server = createFakeServer();
    const client = await signedIn(server);
    // Another tab of the same browser signs out: the session is revoked and the cookie cleared.
    const otherTab = createNetClient({ serverUrl: server.url, fetch: server.fetch });
    await otherTab.auth.restore();
    await otherTab.auth.logout();
    const error = await assertRejects(() => client.http.request("GET", "/api/account"));
    assert(isToyArtError(error, "TAE8002"));
    assertEquals(client.auth.account, null);
    const warnings = logs.records.filter((record) => record.code === "TAE8005");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
  } finally {
    logs.dispose();
  }
});

Deno.test("a keepalive request with an expired token is sent at once, without a refresh", async () => {
  // Lifetime 0: the client sees the token as expired; the fake server still accepts it, as the
  // real one does for a token the session's refresh timer has just renewed.
  const server = createFakeServer({ accessTokenLifetimeSeconds: 0 });
  const client = await signedIn(server);
  const settings = '{"type":"settings","formatVersion":1}';
  await client.accountSettings.put(settings, { keepalive: true });
  const paths = server.requests.map((request) => `${request.method} ${request.path}`);
  assertEquals(paths, ["POST /api/auth/guest", "PUT /api/account/settings"]);
  assertEquals(server.requestsTo("/api/account/settings")[0].keepalive, true);
  assertEquals(server.accountSettings(client.auth.account!.id), settings);
});

Deno.test("a keepalive request answered 401 TAE8606 is not refreshed and retried", async () => {
  const server = createFakeServer();
  const client = await signedIn(server);
  server.expireAccessTokens();
  const error = await assertRejects(() =>
    client.http.request("PUT", "/api/account/settings", {
      json: { type: "settings", formatVersion: 1 },
      keepalive: true,
    })
  );
  assert(isToyArtError(error, "TAE8002"));
  assertEquals(error.details.code, "TAE8606");
  assertEquals(server.requestsTo("/api/auth/refresh").length, 0);
  assertEquals(server.requestsTo("/api/account/settings").length, 1);
});
