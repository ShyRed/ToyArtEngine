/**
 * `deno task procgen:bake` (PROC-17, M11 §14.2): bake a single-Generator Recipe into a GLB with
 * Bake Metadata, or verify that a baked GLB regenerates identically.
 *
 * Usage:
 * - `deno task procgen:bake <recipe> --seed N [--override key=value ...] --out <path>.glb
 *   [--project <dir>]`
 * - `deno task procgen:bake --verify <path>.glb [--project <dir>]`: exit 0 when the GLB
 *   regenerates identically, else 1 (TAE7914)
 *
 * A baked GLB placed under a Project's `content/source/` imports with `deno task assets:import`.
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import { procgenErrors, readBakeMetadata, verifyBake } from "@toyart/procgen/generators";
import { bakeRecipe, parseOverrides } from "./bake_recipe.ts";
import { loadProcgenContext, type ProcgenContext } from "./procgen_context.ts";

/** A parsed `procgen:bake` command line. */
export type BakeCommand =
  | {
    readonly kind: "bake";
    readonly recipe: string;
    readonly seed: number;
    readonly overrides: Readonly<Record<string, unknown>>;
    readonly out: string;
    readonly project?: string;
  }
  | { readonly kind: "verify"; readonly file: string; readonly project?: string };

/** Parses the arguments of §14.2; throws a usage error on anything else. */
export function parseBakeArgs(args: readonly string[]): BakeCommand {
  const values = new Map<string, string>();
  const overrides: string[] = [];
  const positional: string[] = [];
  const valued = ["--seed", "--out", "--project", "--verify", "--override"];
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i].split(/=(.*)/s, 2);
    if (!valued.includes(flag)) {
      if (args[i].startsWith("--")) throw new Error(`unknown option ${flag}`);
      positional.push(args[i]);
      continue;
    }
    const value = inline ?? args[++i];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === "--override") overrides.push(value);
    else values.set(flag, value);
  }
  const project = values.get("--project");
  const verify = values.get("--verify");
  if (verify !== undefined) {
    if (
      positional.length > 0 || overrides.length > 0 || values.has("--seed") ||
      values.has("--out")
    ) {
      throw new Error("--verify takes only the GLB path (and --project)");
    }
    return { kind: "verify", file: verify, project };
  }
  if (positional.length !== 1) throw new Error("give one Recipe name (or --verify <path>.glb)");
  const seedText = values.get("--seed");
  const seed = seedText !== undefined && /^\d+$/.test(seedText) ? Number(seedText) : Number.NaN;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error("--seed N (an integer from 0 to 4294967295) is required");
  }
  const out = values.get("--out");
  if (out === undefined || !out.toLowerCase().endsWith(".glb")) {
    throw new Error("--out <path>.glb is required");
  }
  return {
    kind: "bake",
    recipe: positional[0],
    seed,
    overrides: parseOverrides(overrides),
    out,
    project,
  };
}

/** Runs a parsed command against `context`; returns the exit code. */
export async function executeBake(context: ProcgenContext, command: BakeCommand): Promise<number> {
  if (command.kind === "bake") {
    const { glb, metadata } = bakeRecipe(context, command.recipe, command.seed, command.overrides);
    const folder = command.out.replaceAll("\\", "/").replace(/\/[^/]*$/, "");
    if (folder !== command.out) await Deno.mkdir(folder, { recursive: true });
    await Deno.writeFile(command.out, glb);
    console.log(
      `${command.out}: ${metadata.recipe} (${metadata.generator}@${metadata.generatorVersion}, ` +
        `seed ${metadata.seed}, mesh ${metadata.meshHash})`,
    );
    return 0;
  }
  const glb = await Deno.readFile(command.file);
  readBakeMetadata(glb, command.file); // TAE7914 naming the file when the metadata is missing
  const result = verifyBake(glb, context.generators);
  if (result.ok) {
    console.log(`${command.file}: regenerates identically (mesh ${result.actual})`);
    return 0;
  }
  const error = procgenErrors.invalidBakeMetadata({
    file: command.file,
    reason: `regeneration differs: mesh ${result.actual}, baked ${result.expected}`,
  });
  console.error(error.message);
  return 1;
}

/** Parses and runs the command; returns the process exit code (2 for a usage error). */
export async function runBake(args: readonly string[]): Promise<number> {
  let command: BakeCommand;
  try {
    command = parseBakeArgs(args);
  } catch (error) {
    console.error(`procgen:bake: ${(error as Error).message}`);
    return 2;
  }
  let context: ProcgenContext | undefined;
  try {
    context = await loadProcgenContext(command.project);
    return await executeBake(context, command);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      console.error(`procgen:bake: ${error.message}`);
      return 1;
    }
    if (!isToyArtError(error)) throw error;
    console.error(error.message);
    return 1;
  } finally {
    context?.dispose();
  }
}

if (import.meta.main) Deno.exit(await runBake(Deno.args));
