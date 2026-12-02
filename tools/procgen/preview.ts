/**
 * `deno task procgen:preview` (DEV-24, M11 §14.1, ADR 0081): contact sheet PNGs of a Recipe or a
 * Generator, drawn by the CPU rasterizer, with a `.json` sidecar describing every cell.
 *
 * Usage:
 * - `deno task procgen:preview <generator-or-recipe> [--seed 42] [--count 9]
 *   [--style diorama|storybook] [--size 256] [--out apps/sandbox/e2e/out/procgen] [--glb]
 *   [--project <dir>]`
 * - `deno task procgen:preview --all [--out <dir>] [--project <dir>]`: one sheet per shipped (and
 *   Project) Recipe; CI runs it and uploads the folder as artifact `procgen-previews`.
 *
 * Cell i uses `objectSeed(seed, i)`. Writes `<out>/<name>.png`, `<out>/<name>.json`
 * (`{ name, generator, generatorVersion, seeds, triangles, hashes }`) and, with `--glb`,
 * `<out>/<name>.<seed>.glb` per cell seed (mesh Recipes only).
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import { objectSeed } from "@toyart/procgen";
import { encodePng } from "../visual/png_encode.ts";
import { bakeRecipe } from "./bake_recipe.ts";
import { contactSheet } from "./contact_sheet.ts";
import { loadProcgenContext, type ProcgenContext } from "./procgen_context.ts";
import {
  linearToSrgbByte,
  PREVIEW_STYLES,
  previewLightDirection,
  previewPalette,
  type PreviewStyle,
  previewStylePreset,
} from "./preview_palette.ts";
import {
  type PreviewContext,
  previewOverrides,
  previewRecipeName,
  previewScene,
} from "./preview_scene.ts";
import { previewCamera } from "./preview_view.ts";
import { rasterize } from "./rasterize.ts";

/** Options of one preview sheet. */
export interface PreviewOptions {
  readonly seed: Seed;
  readonly count: number;
  readonly style: PreviewStyle;
  /** Cell size, pixels. */
  readonly size: number;
  /** Also bake one GLB per cell seed (mesh Recipes only). */
  readonly glb: boolean;
}

/** The defaults of §14.1. */
export const PREVIEW_DEFAULTS: PreviewOptions & { readonly out: string } = Object.freeze({
  seed: 42,
  count: 9,
  style: "diorama",
  size: 256,
  glb: false,
  out: "apps/sandbox/e2e/out/procgen",
});

/** The `.json` sidecar of a sheet. */
export interface PreviewSidecar {
  readonly name: string;
  /** null for a step Recipe. */
  readonly generator: string | null;
  readonly generatorVersion: number | null;
  /** The seed of each cell, row-major. */
  readonly seeds: readonly number[];
  /** Triangles drawn per cell. */
  readonly triangles: readonly number[];
  /** Mesh hash (mesh Recipes) or output hash per cell. */
  readonly hashes: readonly string[];
}

/** A rendered sheet: PNG bytes, sidecar and the GLBs (file name → bytes). */
export interface PreviewSheet {
  readonly name: string;
  readonly png: Uint8Array;
  readonly sidecar: PreviewSidecar;
  readonly glbs: ReadonlyMap<string, Uint8Array>;
}

/** Renders the contact sheet of `target` (a Recipe or Generator name). */
export async function previewSheet(
  context: PreviewContext,
  target: string,
  options: PreviewOptions,
): Promise<PreviewSheet> {
  const name = previewRecipeName(context, target);
  const document = context.library.get(name);
  const preset = previewStylePreset(options.style);
  const palette = previewPalette(preset);
  const seeds = Array.from({ length: options.count }, (_, i) => objectSeed(options.seed, i));
  const cells = [];
  const triangles: number[] = [];
  const hashes: string[] = [];
  const glbs = new Map<string, Uint8Array>();
  for (const [cell, seed] of seeds.entries()) {
    const scene = previewScene(context, name, seed, cell);
    const camera = previewCamera(scene.view);
    const light = previewLightDirection(preset, camera.yawDeg);
    cells.push(rasterize(scene.items, { size: options.size, camera, light, palette }));
    triangles.push(scene.triangles);
    hashes.push(scene.hash);
    if (options.glb && scene.view === "three-quarter") {
      const overrides = previewOverrides(context, name, cell);
      glbs.set(`${target}.${seed}.glb`, bakeRecipe(context, name, seed, overrides).glb);
    }
  }
  const gutter = palette.color("warm-gray").map(linearToSrgbByte) as [number, number, number];
  const png = await encodePng(contactSheet(cells, options.size, gutter), { colorType: "rgb" });
  return {
    name: target,
    png,
    sidecar: {
      name: target,
      generator: document.generator,
      generatorVersion: document.generatorVersion,
      seeds,
      triangles,
      hashes,
    },
    glbs,
  };
}

/** Writes a sheet's files into `out` (created when missing). */
export async function writePreviewSheet(sheet: PreviewSheet, out: string): Promise<string[]> {
  await Deno.mkdir(out, { recursive: true });
  const written = [`${out}/${sheet.name}.png`, `${out}/${sheet.name}.json`];
  await Deno.writeFile(written[0], sheet.png);
  await Deno.writeTextFile(written[1], `${JSON.stringify(sheet.sidecar, null, 2)}\n`);
  for (const [file, bytes] of sheet.glbs) {
    written.push(`${out}/${file}`);
    await Deno.writeFile(`${out}/${file}`, bytes);
  }
  return written;
}

/** A parsed command line. */
export interface PreviewCommand {
  /** The Recipe or Generator name; undefined with `--all`. */
  readonly target?: string;
  readonly all: boolean;
  readonly out: string;
  readonly project?: string;
  readonly options: PreviewOptions;
}

/** Parses the arguments of §14.1; throws a usage error on anything else. */
export function parsePreviewArgs(args: readonly string[]): PreviewCommand {
  const values = new Map<string, string>();
  const positional: string[] = [];
  let all = false;
  let glb = false;
  const valued = ["--seed", "--count", "--style", "--size", "--out", "--project"];
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i].split(/=(.*)/s, 2);
    if (flag === "--all") all = true;
    else if (flag === "--glb") glb = true;
    else if (valued.includes(flag)) {
      const value = inline ?? args[++i];
      if (value === undefined) throw new Error(`${flag} needs a value`);
      values.set(flag, value);
    } else if (flag.startsWith("--")) throw new Error(`unknown option ${flag}`);
    else positional.push(args[i]);
  }
  if (all === (positional.length === 1) || positional.length > 1) {
    throw new Error("give one Recipe or Generator name, or --all");
  }
  const style = values.get("--style") ?? PREVIEW_DEFAULTS.style;
  if (!(PREVIEW_STYLES as readonly string[]).includes(style)) {
    throw new Error(`--style must be one of ${PREVIEW_STYLES.join(", ")}`);
  }
  return {
    target: positional[0],
    all,
    out: values.get("--out") ?? PREVIEW_DEFAULTS.out,
    project: values.get("--project"),
    options: {
      seed: integerOption(values, "--seed", PREVIEW_DEFAULTS.seed, 0, 0xffffffff),
      count: integerOption(values, "--count", PREVIEW_DEFAULTS.count, 1, 64),
      size: integerOption(values, "--size", PREVIEW_DEFAULTS.size, 32, 1024),
      style: style as PreviewStyle,
      glb,
    },
  };
}

function integerOption(
  values: ReadonlyMap<string, string>,
  flag: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = values.get(flag);
  if (raw === undefined) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${flag} must be an integer from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

/** Runs the command; returns the process exit code. */
export async function runPreview(args: readonly string[]): Promise<number> {
  let command: PreviewCommand;
  try {
    command = parsePreviewArgs(args);
  } catch (error) {
    console.error(`procgen:preview: ${(error as Error).message}`);
    return 2;
  }
  let context: ProcgenContext | undefined;
  try {
    context = await loadProcgenContext(command.project);
    await writeSheets(context, command);
    return 0;
  } catch (error) {
    console.error(`procgen:preview: ${(error as Error).message}`);
    return 1;
  } finally {
    context?.dispose();
  }
}

/** Renders and writes every sheet the command asks for. */
async function writeSheets(context: PreviewContext, command: PreviewCommand): Promise<void> {
  const targets = command.all
    ? context.library.list().map((summary) => summary.name)
    : [command.target!];
  for (const target of targets) {
    const sheet = await previewSheet(context, target, command.options);
    const files = await writePreviewSheet(sheet, command.out);
    console.log(`${target}: ${files.join(", ")}`);
  }
}

if (import.meta.main) Deno.exit(await runPreview(Deno.args));
