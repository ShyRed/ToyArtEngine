/**
 * The download of a Look Target Level (M21 contract §17.1, §18.2): its Level JSON plus every Recipe
 * it references, directly or through other Recipes, gzip-compressed as one stream, against
 * `limits.generation.levelGzipBytes` (150 kB) of the Budget File; and the Asset IDs it references
 * that are not allowed ("procedural first": no imported mesh or texture beyond the shared toy
 * set). Used by `look_target_size_test.ts`. Not a test file.
 *
 * @module
 */

import { ASSET_ID_PATTERN } from "@toyart/assets";

/** Asset ID prefixes a Look Target may reference freely (Levels, Recipes, Prefabs, graphs, data). */
export const FREE_ASSET_PREFIXES: readonly string[] = [
  "level",
  "recipe",
  "prefab",
  "anim",
  "data",
  "table",
  "dialogue",
  "transformation",
];

/** A Recipe file known by its `name` (how Levels and Recipes reference it). */
export interface RecipeFile {
  readonly name: string;
  readonly path: string;
  readonly text: string;
}

/** What a Look Target downloads. */
export interface LookTargetDownload {
  /** Gzip bytes of the Level JSON followed by every referenced Recipe file. */
  readonly gzipBytes: number;
  /** Names of the Recipes it pulls in, sorted. */
  readonly recipes: readonly string[];
  /** Asset IDs of imported assets (mesh, texture, audio, midi) outside the shared toy set. */
  readonly foreignAssets: readonly string[];
}

/** Every string value in a parsed JSON value, depth first. */
export function jsonStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) { for (const item of value) jsonStrings(item, out); }
  else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) jsonStrings(item, out);
  }
  return out;
}

/** Gzip size of `text` (UTF-8). */
export async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

/**
 * Measures a Level: follows Recipe names (any string equal to a known Recipe's `name`) through
 * Recipes transitively, gzips the Level and those Recipes as one stream, and lists referenced
 * Asset IDs of imported types that `sharedAssets` (the shared toy set) does not contain.
 */
export async function measureLookTarget(
  levelText: string,
  recipes: ReadonlyMap<string, RecipeFile>,
  sharedAssets: ReadonlySet<string>,
): Promise<LookTargetDownload> {
  const pulled = new Map<string, RecipeFile>();
  const foreign = new Set<string>();
  const visit = (text: string) => {
    for (const value of jsonStrings(JSON.parse(text))) {
      const recipe = recipes.get(value);
      if (recipe !== undefined && !pulled.has(value)) {
        pulled.set(value, recipe);
        visit(recipe.text);
      } else if (ASSET_ID_PATTERN.test(value)) {
        const prefix = value.slice(0, value.indexOf("."));
        if (!FREE_ASSET_PREFIXES.includes(prefix) && !sharedAssets.has(value)) foreign.add(value);
      }
    }
  };
  visit(levelText);
  const names = [...pulled.keys()].sort();
  const bundle = [levelText, ...names.map((name) => pulled.get(name)!.text)].join("\n");
  return {
    gzipBytes: await gzipBytes(bundle),
    recipes: names,
    foreignAssets: [...foreign].sort(),
  };
}

/** Every `*.recipe.json` under `dir` (recursive), keyed by its `name`. */
export async function readRecipes(dirs: readonly URL[]): Promise<Map<string, RecipeFile>> {
  const recipes = new Map<string, RecipeFile>();
  for (const dir of dirs) {
    for (const file of await filesUnder(dir, ".recipe.json")) {
      const text = await Deno.readTextFile(file);
      const name = JSON.parse(text).name;
      if (typeof name === "string") recipes.set(name, { name, path: file.pathname, text });
    }
  }
  return recipes;
}

/** The Asset IDs of every `*.asset.json` sidecar under `dir` (recursive): the shared toy set. */
export async function readSidecarAssets(dir: URL): Promise<Set<string>> {
  const assets = new Set<string>();
  for (const file of await filesUnder(dir, ".asset.json")) {
    const asset = JSON.parse(await Deno.readTextFile(file)).asset;
    if (typeof asset === "string") assets.add(asset);
  }
  return assets;
}

/** Files under `dir` whose name ends with `suffix`, recursively (none for a missing folder). */
async function filesUnder(dir: URL, suffix: string): Promise<URL[]> {
  const found: URL[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (entry.isDirectory) {
        found.push(...await filesUnder(new URL(`${entry.name}/`, dir), suffix));
      } else if (entry.isFile && entry.name.endsWith(suffix)) found.push(new URL(entry.name, dir));
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return found;
}
