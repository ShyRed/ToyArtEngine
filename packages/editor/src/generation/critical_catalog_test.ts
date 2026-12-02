/**
 * The critical catalog in the editor (M12 §9.2, §14): parsed from the API answer, fetched once per
 * host through its authenticated HTTP, and unavailable (TAE9612) without a Game server or Account.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  CRITICAL_CATALOG_PATH,
  CRITICAL_CATALOG_RETRY_MS,
  criticalCatalogOf,
  parseCriticalCatalog,
} from "./critical_catalog.ts";
import { CATALOG_FIXTURE } from "./testdata/generation_fixtures.ts";

/** A net client double: a signed-in Account and an HTTP client answering `answer`. */
function fakeNet(answer: () => Promise<unknown>) {
  const requests: string[] = [];
  return {
    requests,
    net: {
      auth: { account: { id: "a1" } },
      http: {
        async request(method: string, path: string) {
          requests.push(`${method} ${path}`);
          return { body: await answer() };
        },
      },
    },
  };
}

/** Waits until `state` leaves "loading". */
async function settled<T extends { readonly status: string }>(read: () => T): Promise<T> {
  for (let i = 0; i < 50 && read().status === "loading"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return read();
}

Deno.test("the catalog answer parses into Generators with typed params", () => {
  const catalog = parseCriticalCatalog(CATALOG_FIXTURE);
  assertEquals(catalog.generators.map((generator) => generator.name), ["layout", "terrain"]);
  const terrain = catalog.get("terrain")!;
  assertEquals([terrain.version, terrain.dataTag, terrain.output], [1, 200, "terrain"]);
  const octaves = terrain.params.find((param) => param.name === "octaves")!;
  assertEquals(octaves.default, 3); // JSON text is read as its value
  const material = terrain.params.find((param) => param.name === "material")!;
  assertEquals([material.default, material.values], ["felt", ["felt", "cork", "wood"]]);
  assertEquals(catalog.get("nope"), undefined);
  assertThrows(() =>
    parseCriticalCatalog({ generators: [{ name: "x", params: [{ name: "p", kind: "vec3" }] }] })
  );
  assertThrows(() => parseCriticalCatalog({}));
});

Deno.test("the catalog is fetched once per host through its HTTP client", async () => {
  const { net, requests } = fakeNet(() => Promise.resolve(CATALOG_FIXTURE));
  const host = { net };
  const state = await settled(() => criticalCatalogOf(host).value);
  assertEquals(state.status, "ready");
  assert(criticalCatalogOf(host) === criticalCatalogOf(host));
  assertEquals(requests, [`GET ${CRITICAL_CATALOG_PATH}`]);
});

Deno.test("without a Game server, an Account or a good answer the catalog is TAE9612", async () => {
  const none = criticalCatalogOf({ net: null }).value;
  assertEquals(none.status === "unavailable" ? none.error.code : "", "TAE9612");
  const signedOut = criticalCatalogOf({ net: { auth: { account: null }, http: {} } }).value;
  assertEquals(signedOut.status, "unavailable");
  const { net } = fakeNet(() => Promise.reject(new Error("TAE8001 no server")));
  const host = { net };
  const failed = await settled(() => criticalCatalogOf(host).value);
  assertEquals(failed.status === "unavailable" ? failed.error.code : "", "TAE9612");
  assert(failed.status === "unavailable" && failed.error.message.includes("TAE8001 no server"));
});

Deno.test("an unavailable catalog is fetched again after a sign-in, into the same signal", async () => {
  const { net, requests } = fakeNet(() => Promise.resolve(CATALOG_FIXTURE));
  const auth = (net as { auth: { account: unknown } }).auth;
  const signedIn = auth.account;
  auth.account = null; // the section shows before session restore signs in
  const host = { net };
  const state = criticalCatalogOf(host, 1_000);
  assertEquals(state.value.status, "unavailable");
  auth.account = signedIn;
  assert(criticalCatalogOf(host, 2_000) === state, "too soon: no new attempt");
  assertEquals(requests, []);
  assert(criticalCatalogOf(host, 1_000 + CRITICAL_CATALOG_RETRY_MS) === state);
  const ready = await settled(() => state.value);
  assertEquals(ready.status, "ready");
  assertEquals(requests, [`GET ${CRITICAL_CATALOG_PATH}`]);
});
