import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNetClient } from "../net_client.ts";
import { createFakeServer } from "../testing/fake_server.ts";

const LEVEL = '{\n  "type": "level",\n  "formatVersion": 3,\n  "id": "level.yard"\n}\n';

/** A signed-in client of a fake server and its documents client for Project "toygame". */
async function signedIn() {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  return { server, documents: client.projectDocuments("toygame") };
}

Deno.test("create, get exactly as stored, update with the Revision, list and history", async () => {
  const { server, documents } = await signedIn();
  assertEquals(await documents.get("level.yard"), null);
  const created = await documents.put("level.yard", LEVEL, null);
  assert(created.ok);
  const put = server.requestsTo("/api/projects/toygame/documents/level.yard")[1];
  assertEquals(put.headers["if-none-match"], "*");
  assertEquals(put.body, LEVEL);

  const fetched = await documents.get("level.yard");
  assertEquals(fetched, { id: "level.yard", revision: created.revision, text: LEVEL });

  const changed = LEVEL.replace("yard", "yard2");
  const updated = await documents.put("level.yard", changed, created.revision);
  assert(updated.ok);
  assertEquals(server.requests.at(-1)!.headers["if-match"], `"${created.revision}"`);
  assertEquals((await documents.get("level.yard"))?.text, changed);

  await documents.put("prefab.box", '{"type":"prefab"}', null);
  assertEquals((await documents.list("level.")).map((d) => [d.id, d.type, d.revision]), [
    ["level.yard", "level", updated.ok ? updated.revision : ""],
  ]);
  assertEquals((await documents.list()).length, 2);
  const history = await documents.history("level.yard");
  assertEquals(history.revisions.map((r) => r.revision), [
    updated.ok ? updated.revision : "",
    created.revision,
  ]);
});

Deno.test("a stale Revision resolves to a conflict with the current one", async () => {
  const { server, documents } = await signedIn();
  const created = await documents.put("level.yard", LEVEL, null);
  assert(created.ok);
  const theirs = server.putDocument("toygame", "level.yard", LEVEL.replace("3", "3 "));
  assertEquals(await documents.put("level.yard", LEVEL, created.revision), {
    ok: false,
    conflict: true,
    currentRevision: theirs,
  });
  assertEquals(await documents.put("level.yard", LEVEL, null), {
    ok: false,
    conflict: true,
    currentRevision: theirs,
  });
  assertEquals(await documents.delete("level.yard", created.revision), {
    ok: false,
    conflict: true,
    currentRevision: theirs,
  });
  assertEquals(await documents.delete("level.yard", theirs), { ok: true, revision: "" });
  assertEquals(await documents.get("level.yard"), null);
});

Deno.test("other problems throw TAE8002 with the server's code", async () => {
  const { documents } = await signedIn();
  const missing = await assertRejects(() => documents.delete("level.none", "r1"));
  assert(isToyArtError(missing, "TAE8002"));
  assertEquals(missing.details.code, "TAE8807");
  const invalid = await assertRejects(() => documents.put("level.bad", "not json", null));
  assert(isToyArtError(invalid, "TAE8002"));
  assertEquals(invalid.details.code, "TAE8806");
});
