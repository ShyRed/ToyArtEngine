/**
 * The Game codegen CLI (M10 contract §4.2):
 *
 * ```sh
 * deno run --allow-read --allow-write <engine>/protocol/game_codegen.ts \
 *   --schema ../protocol/schema.ts --ts src/generated --cs ../Server/Generated \
 *   --namespace ToyGame.Server.Generated --lock ../protocol/protocol.lock.json [--check]
 * ```
 *
 * In a Game the engine path is `.toyart/engine/protocol/game_codegen.ts`. Exits 1 on TAE8201,
 * TAE8202, a missing argument, or (with `--check`) an out-of-date file.
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import { type GameCodegenOptions, generateGameProtocol } from "./codegen.ts";

const USAGE =
  "Usage: game_codegen.ts --schema <schema.ts> --ts <folder> --cs <folder> --namespace <C# namespace> --lock <protocol.lock.json> [--check]";

/** Parses the CLI arguments; returns a message instead of options when one is missing. */
export function parseGameCodegenArgs(args: readonly string[]): GameCodegenOptions | string {
  const values = new Map<string, string>();
  let check = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--check") {
      check = true;
      continue;
    }
    const known = ["--schema", "--ts", "--cs", "--namespace", "--lock"];
    if (!known.includes(arg)) return `Unknown argument "${arg}". ${USAGE}`;
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return `${arg} needs a value. ${USAGE}`;
    values.set(arg, value);
    i++;
  }
  const missing = ["--schema", "--ts", "--cs", "--namespace", "--lock"].filter((key) =>
    !values.has(key)
  );
  if (missing.length > 0) return `Missing ${missing.join(", ")}. ${USAGE}`;
  return {
    schema: values.get("--schema")!,
    tsOut: values.get("--ts")!,
    csOut: values.get("--cs")!,
    csNamespace: values.get("--namespace")!,
    lock: values.get("--lock")!,
    check,
  };
}

async function main(): Promise<void> {
  const options = parseGameCodegenArgs(Deno.args);
  if (typeof options === "string") {
    console.error(options);
    Deno.exit(1);
  }
  try {
    const result = await generateGameProtocol(options);
    if (options.check) {
      if (result.stale.length > 0) {
        console.error("Generated Game protocol files are out of date. Run `deno task codegen`:");
        for (const path of result.stale) console.error(`  ${path}`);
        Deno.exit(1);
      }
      console.log("Generated Game protocol files are up to date.");
      return;
    }
    console.log(
      result.written.length > 0
        ? `Wrote ${result.written.join(", ")}`
        : "Generated Game protocol files already up to date.",
    );
  } catch (error) {
    if (isToyArtError(error)) {
      console.error(error.message);
      Deno.exit(1);
    }
    throw error;
  }
}

if (import.meta.main) {
  await main();
}
