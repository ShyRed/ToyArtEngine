/**
 * The command line of `deno task art:sheet` (M21 contract §17.3):
 *
 * ```text
 * deno task art:sheet [--out apps/sandbox/art-sheet/out] [--renderer webgpu|webgl2]
 *                     [--qualities low,high,ultra] [--url <label>=<url>]... [--no-demo]
 *                     [--no-editor] [--strict] [--subjects <name>,...]
 * deno task art:sheet --merge <dir> [--out ...] [--qualities ...] [--no-demo] [--no-editor]
 * ```
 *
 * - `--renderer` defaults to `auto`: `webgpu` (headed Chrome, `TOYART_E2E_CHANNEL`) when that
 *   browser finds a GPU adapter, else `webgl2` (headless SwiftShader).
 * - `--strict` fails (TAE9724) when a subject's Level does not exist yet; without it the subject
 *   is drawn as "missing" and listed in the JSON index.
 * - `--subjects` captures only the named subjects (a partial sheet; M21 §20.2: CI captures a few
 *   subjects per job to stay under the 10-minute job limit).
 * - `--merge <dir>` captures nothing: it composes one sheet from the partial sheets in the
 *   subfolders of `<dir>` (`art_sheet_merge.ts`).
 *
 * Pure; `art_sheet.ts` runs what this returns.
 *
 * @module
 */

/** A Quality the sheet can show (`QualityLevel` of `@toyart/render`, repeated: tools import no render code). */
export type SheetQuality = "low" | "medium" | "high" | "ultra";
/** Every Quality, low to ultra. */
export const SHEET_QUALITIES: readonly SheetQuality[] = ["low", "medium", "high", "ultra"];

/** The Qualities of a sheet when `--qualities` is not given. */
export const DEFAULT_SHEET_QUALITIES: readonly SheetQuality[] = ["low", "high", "ultra"];
/** Where the sheet goes when `--out` is not given (repository-relative). */
export const DEFAULT_SHEET_OUT = "apps/sandbox/art-sheet/out";

/** One `--url label=url` page. */
export interface SheetUrl {
  readonly label: string;
  readonly url: string;
}

/** What `art:sheet` runs. */
export interface ArtSheetArgs {
  readonly out: string;
  readonly renderer: "auto" | "webgpu" | "webgl2";
  readonly qualities: readonly SheetQuality[];
  readonly urls: readonly SheetUrl[];
  /** Capture the demo's Levels (`--no-demo` turns it off). */
  readonly demo: boolean;
  /** Capture the editor shell (`--no-editor` turns it off). */
  readonly editor: boolean;
  /** A missing subject fails the task instead of drawing a "missing" cell. */
  readonly strict: boolean;
  /** `--subjects`: capture only these subjects (by name); null is every subject. */
  readonly subjects: readonly string[] | null;
  /** `--merge`: the folder whose subfolders hold partial sheets to compose; null captures. */
  readonly merge: string | null;
}

const VALUE_FLAGS = ["--out", "--renderer", "--qualities", "--url", "--subjects", "--merge"];
const SWITCHES = ["--no-demo", "--no-editor", "--strict"];
const LABEL = /^[a-z0-9][a-z0-9-]*$/i;

/** Parses the arguments; throws with a readable message on anything unknown or malformed. */
export function parseArtSheetArgs(args: readonly string[]): ArtSheetArgs {
  const values = new Map<string, string[]>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const [flag, inline] = arg.includes("=") && arg.startsWith("--")
      ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
      : [arg, undefined];
    if (SWITCHES.includes(arg)) {
      values.set(arg, ["1"]);
    } else if (VALUE_FLAGS.includes(flag)) {
      const value = inline ?? args[++i];
      if (value === undefined) throw new Error(`${flag} needs a value`);
      values.set(flag, [...(values.get(flag) ?? []), value]);
    } else {
      throw new Error(
        `Unknown argument ${arg}; known: ${[...VALUE_FLAGS, ...SWITCHES].join(", ")}`,
      );
    }
  }
  const renderer = values.get("--renderer")?.at(-1) ?? "auto";
  if (renderer !== "auto" && renderer !== "webgpu" && renderer !== "webgl2") {
    throw new Error(`--renderer must be webgpu or webgl2, got "${renderer}"`);
  }
  return {
    out: values.get("--out")?.at(-1) ?? DEFAULT_SHEET_OUT,
    renderer,
    qualities: parseQualities(values.get("--qualities")?.at(-1)),
    urls: parseUrls(values.get("--url") ?? []),
    demo: !values.has("--no-demo"),
    editor: !values.has("--no-editor"),
    strict: values.has("--strict"),
    subjects: parseSubjects(values.get("--subjects")?.at(-1)),
    merge: values.get("--merge")?.at(-1) ?? null,
  };
}

/** `a,b` → subject names; unset is null (every subject); an empty or repeating list throws. */
function parseSubjects(text: string | undefined): string[] | null {
  if (text === undefined) return null;
  const names = text.split(",").map((name) => name.trim()).filter((name) => name !== "");
  if (names.length === 0) throw new Error("--subjects needs at least one subject");
  if (new Set(names).size !== names.length) throw new Error("--subjects: a subject repeats");
  return names;
}

/** `low,high,ultra` → Qualities in sheet order; unknown or repeated names throw. */
function parseQualities(text: string | undefined): SheetQuality[] {
  if (text === undefined) return [...DEFAULT_SHEET_QUALITIES];
  const names = text.split(",").map((name) => name.trim()).filter((name) => name !== "");
  if (names.length === 0) throw new Error("--qualities needs at least one Quality");
  for (const name of names) {
    if (!(SHEET_QUALITIES as readonly string[]).includes(name)) {
      throw new Error(`--qualities: unknown Quality "${name}" (${SHEET_QUALITIES.join(", ")})`);
    }
  }
  if (new Set(names).size !== names.length) throw new Error("--qualities: a Quality repeats");
  return SHEET_QUALITIES.filter((quality) => names.includes(quality));
}

/** `label=url` pairs; labels are unique words, URLs absolute http(s). */
function parseUrls(pairs: readonly string[]): SheetUrl[] {
  const urls = pairs.map((pair) => {
    const at = pair.indexOf("=");
    const label = at < 0 ? "" : pair.slice(0, at);
    const url = at < 0 ? "" : pair.slice(at + 1);
    if (!LABEL.test(label)) throw new Error(`--url "${pair}": expected <label>=<url>`);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`--url ${label}: "${url}" is not a URL`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`--url ${label}: only http and https pages`);
    }
    return { label, url: parsed.href };
  });
  if (new Set(urls.map((u) => u.label)).size !== urls.length) {
    throw new Error("--url: a label repeats");
  }
  return urls;
}
