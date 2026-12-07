/**
 * The checks of manifest and sidecar bodies that core `Fields` cannot express (M04 §10.2a, §10.3):
 * Asset ID keys and their type prefixes, the file pattern (TAE7011 in sources), content hashes,
 * aliases, and import settings and meta that fit the entry's asset type.
 *
 * Internal module.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { type AssetType, assetTypeOf, isAssetId } from "../asset_id.ts";
import { CONTENT_HASH_PATTERN } from "../content_hash.ts";
import { audioImportSettingsProblems } from "./audio_settings.ts";

/** The manifest `file` rule (no absolute paths, no "..", no scheme, lower case). */
export const MANIFEST_FILE_PATTERN: RegExp = /^(?!\/)(?!.*\.\.)[a-z0-9._/-]+$/;

/** Import setting keys per asset type. */
const IMPORT_KEYS: Readonly<Partial<Record<AssetType, readonly string[]>>> = {
  mesh: ["compression", "textures"],
  texture: ["usage", "mipmaps"],
  audio: ["audio"],
};

/** Meta keys per asset type (all required when `meta` is present). */
const META_KEYS: Readonly<Partial<Record<AssetType, readonly string[]>>> = {
  mesh: ["bounds", "triangles", "skinned", "bones", "clips", "morphs", "materials"],
  texture: ["width", "height", "colorSpace", "mipmaps", "format"],
  audio: ["mime", "durationS", "sampleRate", "channels"],
};

/** Meta keys an entry may leave out (Asset Manifest v5: an absent bitrate is unknown). */
const OPTIONAL_META_KEYS: Readonly<Partial<Record<AssetType, readonly string[]>>> = {
  audio: ["bitrateKbps"],
};

/** Asset types whose sources carry a sidecar. */
const SIDECAR_TYPES: readonly AssetType[] = ["mesh", "texture", "audio", "midi"];

/** Keys present in `value` (an object) that `allowed` does not list, and allowed keys it lacks. */
function keyProblems(
  value: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
  required: boolean,
  path: string,
  what: string,
  problems: ValidationProblem[],
  optional: readonly string[] = [],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key) && !optional.includes(key)) {
      problems.push({
        path: `${path}.${key}`,
        message: `not a ${what} key (${[...allowed, ...optional].join(", ")})`,
      });
    }
  }
  if (!required) return;
  for (const key of allowed) {
    if (!Object.hasOwn(value, key)) problems.push({ path: `${path}.${key}`, message: "missing" });
  }
}

/** `import` must only hold the keys of the asset type (mesh, texture or audio); documents and midi have none. */
export function checkImportSettings(
  type: AssetType | null,
  settings: unknown,
  path: string,
  problems: ValidationProblem[],
): void {
  if (settings === undefined || type === null) return;
  const keys = IMPORT_KEYS[type];
  if (keys === undefined) {
    problems.push({ path, message: `${type} Assets have no import settings` });
    return;
  }
  if (typeof settings === "object" && settings !== null) {
    keyProblems(settings as Record<string, unknown>, keys, false, path, `${type} import`, problems);
    const audio = (settings as Record<string, unknown>).audio;
    if (type === "audio" && audio !== undefined) {
      problems.push(...audioImportSettingsProblems(audio, `${path}.audio`));
    }
  }
}

/** `alternates`: audio entries only; each a listable file with a hash, none equal to `file`. */
function checkAlternates(
  type: AssetType | null,
  entry: EntryView,
  path: string,
  problems: ValidationProblem[],
): void {
  if (entry.alternates === undefined) return;
  if (type !== "audio") {
    problems.push({ path, message: `${type ?? "unknown"} Assets have no alternates` });
    return;
  }
  const files = new Set<unknown>([entry.file]);
  entry.alternates.forEach((alternate, index) => {
    const at = `${path}[${index}]`;
    checkFile(alternate?.file, `${at}.file`, problems);
    checkHash(alternate?.hash, `${at}.hash`, problems);
    if (files.has(alternate?.file)) {
      problems.push({ path: `${at}.file`, message: "names the file of another encoding" });
    }
    files.add(alternate?.file);
  });
}

/** A list of Asset IDs: every item a valid ID, none equal to `self`. */
function checkIdList(
  ids: readonly unknown[] | undefined,
  self: string,
  path: string,
  problems: ValidationProblem[],
): void {
  ids?.forEach((id, index) => {
    if (typeof id !== "string" || !isAssetId(id)) {
      problems.push({
        path: `${path}[${index}]`,
        message: `${JSON.stringify(id)} is not an Asset ID`,
      });
    } else if (id === self) {
      problems.push({ path: `${path}[${index}]`, message: `"${id}" names the Asset itself` });
    }
  });
}

/** A file path relative to the content root. */
function checkFile(file: unknown, path: string, problems: ValidationProblem[]): void {
  if (typeof file !== "string" || !MANIFEST_FILE_PATTERN.test(file)) {
    problems.push({
      path,
      message: `${
        JSON.stringify(file)
      } is not a path inside the content root (lower-case relative path with "/", no "..", no scheme)`,
    });
  }
}

/** A `"sha256-<hex>"` content hash. */
function checkHash(hash: unknown, path: string, problems: ValidationProblem[]): void {
  if (typeof hash !== "string" || !CONTENT_HASH_PATTERN.test(hash)) {
    problems.push({ path, message: 'expected "sha256-" + 64 lower-case hex digits' });
  }
}

/** The shape of one manifest entry as `validate` sees it (fields already checked by core). */
interface EntryView {
  readonly type?: AssetType;
  readonly file?: unknown;
  readonly hash?: unknown;
  readonly deps?: readonly unknown[];
  readonly links?: readonly unknown[];
  readonly aliases?: readonly unknown[];
  readonly import?: unknown;
  readonly source?: { readonly file?: unknown; readonly hash?: unknown };
  readonly meta?: Readonly<Record<string, unknown>>;
  readonly alternates?: readonly { readonly file?: unknown; readonly hash?: unknown }[];
}

/** Checks of one entry `assets[id]`. */
function checkEntry(id: string, entry: EntryView, problems: ValidationProblem[]): void {
  const path = `assets.${id}`;
  const prefixType = assetTypeOf(id);
  if (prefixType === null) {
    problems.push({ path, message: `"${id}" is not an Asset ID` });
  } else if (entry.type !== undefined && entry.type !== prefixType) {
    problems.push({
      path: `${path}.type`,
      message: `"${entry.type}" does not match the ID prefix (a ${prefixType} Asset)`,
    });
  }
  checkFile(entry.file, `${path}.file`, problems);
  checkHash(entry.hash, `${path}.hash`, problems);
  checkIdList(entry.deps, id, `${path}.deps`, problems);
  checkIdList(entry.links, id, `${path}.links`, problems);
  checkIdList(entry.aliases, id, `${path}.aliases`, problems);
  const type = entry.type ?? prefixType;
  checkImportSettings(type, entry.import, `${path}.import`, problems);
  checkAlternates(type, entry, `${path}.alternates`, problems);
  if (entry.source !== undefined) {
    checkFile(entry.source.file, `${path}.source.file`, problems);
    checkHash(entry.source.hash, `${path}.source.hash`, problems);
  }
  if (entry.meta !== undefined && type !== null) {
    const keys = META_KEYS[type];
    if (keys === undefined) {
      problems.push({ path: `${path}.meta`, message: `${type} Assets have no meta` });
    } else {keyProblems(
        entry.meta,
        keys,
        true,
        `${path}.meta`,
        `${type} meta`,
        problems,
        OPTIONAL_META_KEYS[type],
      );}
  }
}

/** Checks of a manifest body: every entry, and aliases that name no entry and no other alias. */
export function checkManifestAssets(
  assets: Readonly<Record<string, unknown>> | undefined,
  problems: ValidationProblem[],
): void {
  if (assets === undefined || typeof assets !== "object" || assets === null) return;
  const aliasOwner = new Map<string, string>();
  for (const id of Object.keys(assets)) {
    const entry = assets[id];
    if (typeof entry !== "object" || entry === null) continue;
    checkEntry(id, entry as EntryView, problems);
    for (const alias of (entry as EntryView).aliases ?? []) {
      if (typeof alias !== "string") continue;
      const owner = aliasOwner.get(alias);
      if (Object.hasOwn(assets, alias)) {
        problems.push({
          path: `assets.${id}.aliases`,
          message: `"${alias}" is also an Asset of its own`,
        });
      } else if (owner !== undefined) {
        problems.push({
          path: `assets.${id}.aliases`,
          message: `"${alias}" is already an alias of "${owner}"`,
        });
      } else {
        aliasOwner.set(alias, id);
      }
    }
  }
}

/** Checks of a sidecar body: `aliases` of the same type as `asset`, import settings of its type. */
export function checkSidecarBody(
  body: {
    readonly asset?: unknown;
    readonly aliases?: readonly unknown[];
    readonly import?: unknown;
  },
  problems: ValidationProblem[],
): void {
  const asset = typeof body.asset === "string" ? body.asset : "";
  const type = assetTypeOf(asset);
  if (type === null) {
    problems.push({ path: "asset", message: `${JSON.stringify(body.asset)} is not an Asset ID` });
  } else if (!SIDECAR_TYPES.includes(type)) {
    problems.push({
      path: "asset",
      message: `sidecars are for mesh, texture, audio and midi sources, not ${type}`,
    });
  }
  checkIdList(body.aliases, asset, "aliases", problems);
  body.aliases?.forEach((alias, index) => {
    if (
      typeof alias === "string" && type !== null && assetTypeOf(alias) !== null &&
      assetTypeOf(alias) !== type
    ) {
      problems.push({ path: `aliases[${index}]`, message: `"${alias}" is not a ${type} ID` });
    }
  });
  checkImportSettings(type, body.import, "import", problems);
}
