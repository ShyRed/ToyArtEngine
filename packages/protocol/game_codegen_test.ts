/**
 * Game codegen (M10 contract §4.2, §16.1 row 1): the template's schema defines its Game Actions; the
 * committed outputs of the test Game schema and of the template's schema equal what the generator
 * writes; `generateGameProtocol` writes, checks and refuses (TAE8202); the CLI parses its arguments.
 */

import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import {
  buildGameModel,
  GAME_CS_FILE,
  GAME_TS_FILE,
  generateGameProtocol,
  renderGameProtocol,
} from "./codegen.ts";
import { parseGameCodegenArgs } from "./game_codegen.ts";
import * as testSchema from "./testdata/test_game_schema.ts";

const repo = new URL("../../", import.meta.url);

async function text(path: string): Promise<string> {
  return (await Deno.readTextFile(new URL(path, repo))).replaceAll("\r\n", "\n");
}

Deno.test("the test Game schema's committed outputs equal the generated ones", async () => {
  const model = buildGameModel(testSchema, "test_game_schema.ts");
  const previous = JSON.parse(await text("packages/protocol/testdata/protocol.lock.json"));
  const out = await renderGameProtocol(
    model,
    "ToyArtEngine.Server.Tests.Protocol.Generated",
    previous,
  );
  assertEquals(out.ts, await text("packages/protocol/testdata/generated/game_protocol.g.ts"));
  assertEquals(
    out.cs,
    await text("server/tests/ToyArtEngine.Server.Tests/Protocol/Generated/TestGameProtocol.g.cs"),
  );
  assertEquals(out.lock, await text("packages/protocol/testdata/protocol.lock.json"));
});

Deno.test("the template's schema defines its Game Actions and its committed outputs are generated", async () => {
  const schema = new URL("templates/content/toyart-game/protocol/schema.ts", repo);
  const model = buildGameModel(await import(schema.href), "template");
  const collect = model.actions.find((action) => action.name === "CollectMarble");
  assertEquals(collect?.tag, 10001);
  assertEquals(collect?.errors.map((error) => [error.code, error.key]), [
    ["TOY1001", "game.errors.notInReach"],
    ["TOY1002", "game.errors.alreadyCollected"],
  ]);
  assertEquals(model.tables.map((table) => table.assetId), ["table.items"]);
  const lock = JSON.parse(await text("templates/content/toyart-game/protocol/protocol.lock.json"));
  const out = await renderGameProtocol(model, "ToyGame.Server.Generated", lock);
  assertEquals(
    out.ts,
    await text("templates/content/toyart-game/client/src/generated/game_protocol.g.ts"),
  );
  assertEquals(
    out.cs,
    await text("templates/content/toyart-game/Server/Generated/GameProtocol.g.cs"),
  );
  assertEquals(out.lock, await text("templates/content/toyart-game/protocol/protocol.lock.json"));
});

Deno.test("the generated TS declares descriptors, errors, tables and struct codecs", async () => {
  const ts = await text("packages/protocol/testdata/generated/game_protocol.g.ts");
  for (
    const line of [
      "export const CollectMarble: GameActionDescriptor<CollectMarbleRequest, CollectMarbleResult>",
      'notInReach: { code: "TOY1001", key: "game.errors.notInReach" }',
      "export const MarbleCollected: GameEventDescriptor<MarbleCollectedEvent>",
      "export const Bump: EntityMessageDescriptor<BumpMessage>",
      "export const itemsTable: DataTableDescriptor<ItemDef>",
      "export const ItemDefCodec: PayloadCodec<ItemDef>",
      "// deno-fmt-ignore-file",
    ]
  ) {
    assertStringIncludes(ts, line);
  }
});

Deno.test("Critical Data (M12 §3.3): a TS type and descriptor, a C# record registered by AddGameProtocol", async () => {
  const ts = await text("packages/protocol/testdata/generated/game_protocol.g.ts");
  for (
    const line of [
      "export interface MarbleField {",
      "export const MarbleFieldDescriptor: CriticalDataDescriptor<MarbleField> = defineCriticalData(",
      "export const MarbleFieldCodec: PayloadCodec<MarbleField>",
    ]
  ) {
    assertStringIncludes(ts, line);
  }
  const cs = await text(
    "server/tests/ToyArtEngine.Server.Tests/Protocol/Generated/TestGameProtocol.g.cs",
  );
  for (
    const line of [
      'new(10300, "criticalData", "MarbleField"),',
      "public static readonly CriticalDataDescriptor<MarbleField> MarbleFieldDescriptor =",
      "public void RegisterCriticalData()",
      "global::ToyArtEngine.Server.Generation.Critical.CriticalDataFormats.Register(MarbleFieldDescriptor);",
    ]
  ) {
    assertStringIncludes(cs, line);
  }
  const template = await text("templates/content/toyart-game/Server/Generated/GameProtocol.g.cs");
  assert(!template.includes("RegisterCriticalData"), "no criticalData(): the interface default");
});

Deno.test("generateGameProtocol writes, then finds nothing stale, then reports a changed file", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const options = {
      schema: new URL("./testdata/test_game_schema.ts", import.meta.url).pathname.replace(
        /^\/([A-Za-z]:)/,
        "$1",
      ),
      tsOut: `${dir}/client/src/generated`,
      csOut: `${dir}/Server/Generated`,
      csNamespace: "Sample.Generated",
      lock: `${dir}/protocol/protocol.lock.json`,
    };
    const first = await generateGameProtocol(options);
    assertEquals(first.written.length, 3);
    assertStringIncludes(
      await Deno.readTextFile(`${dir}/Server/Generated/${GAME_CS_FILE}`),
      "namespace Sample.Generated;",
    );
    const check = await generateGameProtocol({ ...options, check: true });
    assertEquals(check.stale, []);
    assertEquals(check.unchanged.length, 3);
    await Deno.writeTextFile(`${dir}/client/src/generated/${GAME_TS_FILE}`, "// edited\n");
    const stale = await generateGameProtocol({ ...options, check: true });
    assertEquals(stale.stale.length, 1);
    assertEquals(stale.written, []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("an invalid Game schema fails with TAE8202 listing the problems", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const schema = `${dir}/schema.ts`;
    const dsl = new URL("./mod.ts", import.meta.url).href;
    await Deno.writeTextFile(
      schema,
      `import { gameAction } from "${dsl}";\nexport const protocolVersion = 1;\n` +
        `export const Low = gameAction(5, "Low", "", { request: {}, result: {} });\n`,
    );
    const error = await assertRejects(() =>
      generateGameProtocol({
        schema,
        tsOut: dir,
        csOut: dir,
        csNamespace: "X",
        lock: `${dir}/lock.json`,
      })
    );
    assert(isToyArtError(error, "TAE8202"), String(error));
    assertStringIncludes(error.message, "tag 5 must be an integer in 10000..2147483647");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the CLI arguments: every option, --check, and missing or unknown ones", () => {
  assertEquals(
    parseGameCodegenArgs([
      "--schema",
      "../protocol/schema.ts",
      "--ts",
      "src/generated",
      "--cs",
      "../Server/Generated",
      "--namespace",
      "ToyGame.Server.Generated",
      "--lock",
      "../protocol/protocol.lock.json",
      "--check",
    ]),
    {
      schema: "../protocol/schema.ts",
      tsOut: "src/generated",
      csOut: "../Server/Generated",
      csNamespace: "ToyGame.Server.Generated",
      lock: "../protocol/protocol.lock.json",
      check: true,
    },
  );
  assertStringIncludes(String(parseGameCodegenArgs(["--schema", "a"])), "Missing --ts");
  assertStringIncludes(String(parseGameCodegenArgs(["--wat"])), 'Unknown argument "--wat"');
  assertStringIncludes(String(parseGameCodegenArgs(["--schema"])), "--schema needs a value");
});
