import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNetClient, resolveServerUrl } from "./net_client.ts";

Deno.test("resolveServerUrl keeps absolute http(s) origins without a trailing slash", () => {
  assertEquals(resolveServerUrl("http://localhost:5080/"), "http://localhost:5080");
  assertEquals(resolveServerUrl("https://game.example"), "https://game.example");
});

Deno.test("resolveServerUrl throws TAE8006 for relative, non-http and missing URLs", () => {
  for (const url of ["/api", "ftp://example.com", "not a url"]) {
    const error = assertThrows(() => resolveServerUrl(url));
    assert(isToyArtError(error, "TAE8006"), url);
  }
  // Deno has no page origin.
  const error = assertThrows(() => resolveServerUrl(undefined));
  assert(isToyArtError(error, "TAE8006"));
});

Deno.test("until the HTTP client exists, server calls reject with TAE8001 and logout resolves", async () => {
  const client = createNetClient({ serverUrl: "http://localhost:5080" });
  assertEquals(client.serverUrl, "http://localhost:5080");
  assertEquals(client.auth.account, null);
  assertEquals(client.auth.version, 0);
  for (
    const call of [
      () => client.auth.restore(),
      () => client.auth.guest(),
      () => client.http.request("GET", "/api/account"),
      () => client.accountSettings.get(),
    ]
  ) {
    const error = await assertRejects(call);
    assert(isToyArtError(error, "TAE8001"));
  }
  await client.auth.logout();
  client.auth.onChange(() => {})();
  client.dispose();
});
