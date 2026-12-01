/**
 * Protocol code generator (M09 contract §3). Reads `protocol/schema.ts` and writes:
 * - `packages/net/src/generated/protocol.g.ts` (TS types, codec, JSON codec, validators)
 * - `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` (C# classes and codecs)
 * - `protocol/protocol.lock.json` (the shipped layout; TAE8201 on a breaking change)
 * - `schemas/fixtures/protocol/messages.json` (QA-06 fixtures)
 * - `server/src/ToyArtEngine.Server/Gameplay/EngineActions.g.cs` (the built-in Game Action and
 *   event descriptors, M10 §4.4)
 * - the test Game protocol of `packages/protocol/testdata/` (TS golden file, its lock, the C# file
 *   the server tests compile) and `schemas/fixtures/protocol/game-payloads.json`
 * - the template's Game protocol when `templates/content/toyart-game/protocol/schema.ts` exists
 *
 * Usage:
 * - `deno task codegen`        regenerate everything
 * - `deno task codegen:check`  exit with code 1 if any output is out of date (used by CI)
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import * as schema from "./schema.ts";
import * as testGameSchema from "../packages/protocol/testdata/test_game_schema.ts";
import { generateCSharp } from "./codegen/cs_codegen.ts";
import {
  formatFixtures,
  formatGamePayloads,
  generateFixtures,
  generateGamePayloadFixtures,
} from "./codegen/fixtures.ts";
import { lockOf, type ProtocolLock, resolveLock } from "../packages/protocol/src/lock.ts";
import { buildModel, ProtocolSchemaError, schemaHash } from "../packages/protocol/src/model.ts";
import { generateGameCSharp } from "../packages/protocol/src/cs_game_codegen.ts";
import { buildGameModel, renderGameProtocol } from "../packages/protocol/codegen.ts";
import { GENERATED_NOTICE, generateTypeScript } from "./codegen/ts_codegen.ts";

const repoRoot = new URL("../", import.meta.url);

/** Output files, relative to the repository root. */
export const OUTPUTS = {
  ts: "packages/net/src/generated/protocol.g.ts",
  cs: "server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs",
  /** The built-in Game Action and event descriptors on the server (M10 §4.4). */
  engineActions: "server/src/ToyArtEngine.Server/Gameplay/EngineActions.g.cs",
  lock: "protocol/protocol.lock.json",
  fixtures: "schemas/fixtures/protocol/messages.json",
  /** The TS↔C# Game payload fixture from the test Game schema (M10 §16.2). */
  gamePayloads: "schemas/fixtures/protocol/game-payloads.json",
  testGameTs: "packages/protocol/testdata/generated/game_protocol.g.ts",
  testGameCs: "server/tests/ToyArtEngine.Server.Tests/Protocol/Generated/TestGameProtocol.g.cs",
  testGameLock: "packages/protocol/testdata/protocol.lock.json",
} as const;

/** The template's Game protocol (M10 §4.2, §14.1); generated only when its schema exists. */
export const TEMPLATE_GAME = {
  root: "templates/content/toyart-game/",
  schema: "templates/content/toyart-game/protocol/schema.ts",
  ts: "templates/content/toyart-game/client/src/generated/game_protocol.g.ts",
  cs: "templates/content/toyart-game/Server/Generated/GameProtocol.g.cs",
  lock: "templates/content/toyart-game/protocol/protocol.lock.json",
  namespace: "ToyGame.Server.Generated",
} as const;

/** The C# namespace of the test Game protocol the server tests compile. */
export const TEST_GAME_NAMESPACE = "ToyArtEngine.Server.Tests.Protocol.Generated";

/** Every generated file's path and content. Throws TAE8201, TAE8202 or a schema error. */
export async function generateAll(
  previousLock: ProtocolLock | undefined,
  readLock: (path: string) => Promise<ProtocolLock | undefined> = () => Promise.resolve(undefined),
): Promise<[string, string][]> {
  const model = buildModel(schema);
  const hash = await schemaHash(model);
  const lock = resolveLock(previousLock, lockOf(model, hash));
  const engineActions = generateGameCSharp(model, hash, {
    namespace: "ToyArtEngine.Server.Gameplay",
    className: "EngineActions",
    externalTypes: true,
    notice: [GENERATED_NOTICE[1], GENERATED_NOTICE[2]],
  });

  const testModel = buildGameModel(
    testGameSchema,
    "packages/protocol/testdata/test_game_schema.ts",
  );
  const testGame = await renderGameProtocol(
    testModel,
    TEST_GAME_NAMESPACE,
    await readLock(OUTPUTS.testGameLock),
  );
  const outputs: [string, string][] = [
    [OUTPUTS.ts, await formatWithDeno(generateTypeScript(model, hash), "ts")],
    [OUTPUTS.cs, generateCSharp(model, hash)],
    [OUTPUTS.engineActions, engineActions],
    [OUTPUTS.lock, await formatWithDeno(JSON.stringify(lock), "json")],
    [OUTPUTS.fixtures, formatFixtures(generateFixtures(model))],
    [OUTPUTS.gamePayloads, formatGamePayloads(generateGamePayloadFixtures(testModel))],
    [OUTPUTS.testGameTs, testGame.ts],
    [OUTPUTS.testGameCs, testGame.cs],
    [OUTPUTS.testGameLock, testGame.lock],
  ];

  const templateSchema = new URL(TEMPLATE_GAME.schema, repoRoot);
  if (await exists(templateSchema)) {
    const templateModel = buildGameModel(await import(templateSchema.href), TEMPLATE_GAME.schema);
    const template = await renderGameProtocol(
      templateModel,
      TEMPLATE_GAME.namespace,
      await readLock(TEMPLATE_GAME.lock),
    );
    outputs.push(
      [TEMPLATE_GAME.ts, template.ts],
      [TEMPLATE_GAME.cs, template.cs],
      [TEMPLATE_GAME.lock, template.lock],
    );
  }
  return outputs;
}

async function exists(url: URL): Promise<boolean> {
  try {
    await Deno.stat(url);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

/** Formats source with `deno fmt` so the output matches the repo style. */
async function formatWithDeno(source: string, ext: "ts" | "json"): Promise<string> {
  const command = new Deno.Command(Deno.execPath(), {
    args: ["fmt", `--ext=${ext}`, "-"],
    cwd: repoRoot,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  });
  const child = command.spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(source));
  await writer.close();
  const { code, stdout, stderr } = await child.output();
  if (code !== 0) {
    throw new Error(`deno fmt failed on generated ${ext}:\n${new TextDecoder().decode(stderr)}`);
  }
  return new TextDecoder().decode(stdout);
}

/** Reads a file, or returns undefined if it does not exist. Line endings are normalized to LF. */
async function readIfExists(url: URL): Promise<string | undefined> {
  try {
    return (await Deno.readTextFile(url)).replaceAll("\r\n", "\n");
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return undefined;
    throw error;
  }
}

async function main(): Promise<void> {
  const checkOnly = Deno.args.includes("--check");
  const lockText = await readIfExists(new URL(OUTPUTS.lock, repoRoot));
  let outputs: [string, string][];
  try {
    outputs = await generateAll(
      lockText === undefined ? undefined : JSON.parse(lockText),
      async (path) => {
        const text = await readIfExists(new URL(path, repoRoot));
        return text === undefined ? undefined : JSON.parse(text);
      },
    );
  } catch (error) {
    if (isToyArtError(error) || error instanceof ProtocolSchemaError) {
      console.error(error.message);
      Deno.exit(1);
    }
    throw error;
  }

  const stale: string[] = [];
  for (const [path, content] of outputs) {
    const url = new URL(path, repoRoot);
    if ((await readIfExists(url)) === content) continue;
    stale.push(path);
    if (!checkOnly) {
      await Deno.mkdir(new URL(".", url), { recursive: true });
      await Deno.writeTextFile(url, content);
    }
  }

  if (checkOnly) {
    if (stale.length > 0) {
      console.error("Generated protocol files are out of date. Run `deno task codegen`:");
      for (const path of stale) console.error(`  ${path}`);
      Deno.exit(1);
    }
    console.log("Generated protocol files are up to date.");
    return;
  }
  console.log(
    stale.length > 0 ? `Wrote ${stale.join(", ")}` : "Generated protocol files already up to date.",
  );
}

if (import.meta.main) {
  await main();
}
