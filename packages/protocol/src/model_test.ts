/**
 * Game schema rules (M10 contract §1 inv. 2, §4.1): tag ranges, unique tags, no engine messages in
 * Game schemas, data table keys and Asset IDs, server-visible Component fields, error limits.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  dataTable,
  entityMessage,
  gameAction,
  gameEvent,
  message,
  serverComponent,
  struct,
  t,
} from "../mod.ts";
import {
  buildModel,
  canonicalDescription,
  ProtocolSchemaError,
  type SchemaModule,
} from "./model.ts";
import * as testSchema from "../testdata/test_game_schema.ts";

function problemsOf(module: SchemaModule, target: "engine" | "game" = "game"): readonly string[] {
  return assertThrows(() => buildModel(module, target), ProtocolSchemaError).problems;
}

function assertProblem(module: SchemaModule, pattern: RegExp, target?: "engine" | "game"): void {
  const problems = problemsOf(module, target);
  assert(problems.some((p) => pattern.test(p)), `no problem matches ${pattern}: ${problems}`);
}

const ping = gameAction(10001, "Ping", "", { request: {}, result: {} });

Deno.test("the test Game schema resolves every item kind", () => {
  const model = buildModel(testSchema, "game");
  assertEquals(model.version, 1);
  assertEquals(model.messages, []);
  assertEquals(model.actions.map((a) => [a.tag, a.name]), [
    [10001, "CollectMarble"],
    [10002, "StoreBlob"],
  ]);
  assertEquals(model.actions[0].request.name, "CollectMarbleRequest");
  assertEquals(model.actions[0].errors.map((e) => e.name), ["notInReach", "gone"]);
  assertEquals(model.events.map((e) => e.payload.name), ["MarbleCollectedEvent"]);
  assertEquals(model.entityMessages.map((m) => m.payload.name), ["BumpMessage"]);
  assertEquals(model.tables, [{
    name: "items",
    doc: "The item definitions.",
    row: "ItemDef",
    key: "id",
    assetId: "table.items",
  }]);
  assertEquals(model.serverComponents.map((c) => c.typeBase), ["WindUp"]);
  assertEquals(model.criticalData.map((c) => [c.tag, c.name]), [[10300, "MarbleField"]]);
  // Payload structs are owned by their items, not part of the exported structs; a Critical Data
  // payload struct is a schema struct (M12 §3).
  assertEquals(model.structs.map((s) => s.name).sort(), ["ItemDef", "MarbleField", "TablePoint"]);
});

Deno.test("Game tags are 10000..2147483647, engine tags 1..9999", () => {
  assertProblem({
    protocolVersion: 1,
    Low: gameAction(9999, "Low", "", { request: {}, result: {} }),
  }, /tag 9999 must be an integer in 10000\.\.2147483647/);
  assertProblem(
    { protocolVersion: 1, messages: [], High: gameEvent(10000, "High", "", {}) },
    /tag 10000 must be an integer in 1\.\.9999/,
    "engine",
  );
  assertEquals(buildModel({ protocolVersion: 1, ping }, "game").actions.length, 1);
});

Deno.test("tags are unique across actions, events and Entity messages", () => {
  assertProblem(
    { protocolVersion: 1, ping, Bump: entityMessage(10001, "Bump", "", { x: "float32" }) },
    /Duplicate tag 10001 \(Bump and Ping\)|Duplicate tag 10001 \(Ping and Bump\)/,
  );
});

Deno.test("a Game schema declares no engine messages", () => {
  assertProblem(
    { protocolVersion: 1, Hi: message(1, "Hi", "", "toServer", {}) },
    /message\(\.\.\.\) is not allowed in a Game schema/,
  );
  assertProblem({ protocolVersion: 1, messages: [] }, /may not export `messages`/);
});

Deno.test("data tables need a string key field and a table.<kebab> Asset ID", () => {
  const Row = struct("Row", "", { id: t.string(8), n: "int32" });
  assertProblem(
    { protocolVersion: 1, Row, rows: dataTable("rows", "", Row, { key: "n" }) },
    /key "n" must be a string field of Row/,
  );
  assertProblem(
    { protocolVersion: 1, Row, rows: dataTable("rows", "", Row, { key: "id", assetId: "rows" }) },
    /assetId "rows" must be "table\.<kebab-name>"/,
  );
  assertEquals(dataTable("itemDefs", "", Row, { key: "id" }).assetId, "table.item-defs");
});

Deno.test("server-visible Components hold scalars, strings and optionals of those", () => {
  const Vec = struct("Vec", "", { x: "float32" });
  assertProblem(
    { protocolVersion: 1, Vec, hp: serverComponent("hp", "", { at: Vec }) },
    /hp\.at: only bool, integers, floats, strings and optionals/,
  );
  assertProblem(
    { protocolVersion: 1, hp: serverComponent("hp", "", { tags: t.array(t.string(4), 2) }) },
    /hp\.tags: only/,
  );
  assertEquals(
    buildModel({
      protocolVersion: 1,
      hp: serverComponent("hp", "", { n: "int32", s: t.optional(t.string(4)) }),
    }, "game").serverComponents[0].fields.length,
    2,
  );
});

Deno.test("Game errors have camelCase names, codes ≤ 16 and keys ≤ 128 characters", () => {
  const action = (errors: Record<string, { code: string; key: string }>) =>
    gameAction(10001, "Act", "", { request: {}, result: {}, errors });
  assertProblem(
    { protocolVersion: 1, a: action({ Bad: { code: "X", key: "k" } }) },
    /must be camelCase/,
  );
  assertProblem(
    { protocolVersion: 1, a: action({ long: { code: "X".repeat(17), key: "k" } }) },
    /longer than 16/,
  );
  assertProblem(
    { protocolVersion: 1, a: action({ long: { code: "X", key: "k".repeat(129) } }) },
    /longer than 128/,
  );
});

Deno.test("payload type names may not clash with other types", () => {
  const PingRequest = struct("PingRequest", "", {});
  assertProblem({ protocolVersion: 1, ping, PingRequest }, /Type name PingRequest is used twice/);
});

Deno.test("a schema without Game items keeps its canonical description", () => {
  const description = canonicalDescription(
    buildModel({ protocolVersion: 1, messages: [message(1, "A", "", "toServer", {})] }),
  );
  assert(!description.includes("actions"));
});
