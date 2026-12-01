/**
 * Protocol code generator (M09 contract §3). Reads `protocol/schema.ts` and writes:
 * - `packages/net/src/generated/protocol.g.ts` (TS types, codec, JSON codec, validators)
 * - `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` (C# classes and codecs)
 * - `protocol/protocol.lock.json` (the shipped layout; TAE8201 on a breaking change)
 * - `schemas/fixtures/protocol/messages.json` (QA-06 fixtures)
 *
 * Usage:
 * - `deno task codegen`        regenerate everything
 * - `deno task codegen:check`  exit with code 1 if any output is out of date (used by CI)
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import * as schema from "./schema.ts";
import { generateCSharp } from "./codegen/cs_codegen.ts";
import { formatFixtures, generateFixtures } from "./codegen/fixtures.ts";
import { lockOf, type ProtocolLock, resolveLock } from "./codegen/lock.ts";
import { buildModel, ProtocolSchemaError, schemaHash } from "./codegen/model.ts";
import { generateTypeScript } from "./codegen/ts_codegen.ts";

const repoRoot = new URL("../", import.meta.url);

/** Output files, relative to the repository root. */
export const OUTPUTS = {
  ts: "packages/net/src/generated/protocol.g.ts",
  cs: "server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs",
  lock: "protocol/protocol.lock.json",
  fixtures: "schemas/fixtures/protocol/messages.json",
} as const;

/** Every generated file's path and content. Throws TAE8201 or a schema error. */
export async function generateAll(
  previousLock: ProtocolLock | undefined,
): Promise<[string, string][]> {
  const model = buildModel(schema);
  const hash = await schemaHash(model);
  const lock = resolveLock(previousLock, lockOf(model, hash));
  return [
    [OUTPUTS.ts, await formatWithDeno(generateTypeScript(model, hash), "ts")],
    [OUTPUTS.cs, generateCSharp(model, hash)],
    [OUTPUTS.lock, await formatWithDeno(JSON.stringify(lock), "json")],
    [OUTPUTS.fixtures, formatFixtures(generateFixtures(model))],
  ];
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
    outputs = await generateAll(lockText === undefined ? undefined : JSON.parse(lockText));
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
