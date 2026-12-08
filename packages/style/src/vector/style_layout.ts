/**
 * The Style Vector layout (M03 contract §4.1): one flat Float64Array of numbers, generated once at
 * module load by a walk over `stylePresetFields`.
 *
 * Generation rules (contract table): numbers are `scalar` (`angle` when the unit is "deg" and the
 * field's range spans a full turn: hues, yaws, azimuths, roll; a bounded magnitude in degrees such
 * as a field of view or an elevation is a `scalar`, so blends and transitions agree); hex
 * colors are `color` (3 OKLab floats); Style Colors (`field.color`) are `color` plus a discrete
 * reference string (listed in `colorRefs`); booleans are one `weight`; enums one `weight` per member
 * (`path=member`), except `camera.projection` and the Material Family bake recipes, which are
 * discrete; lists of enums one membership `weight` per member; strings and string lists are
 * discrete; ranges and number lists expand to `.0`, `.1`, ...; the `post.dof` variant has one-hot
 * tag weights plus every case's fields under `post.dof.<case>.*` with `branch` set; optional objects contribute their fields; keyed
 * records (`materials`, `ui.colors`) expand per key; `palette.slots` lives in the Palette Vector.
 *
 * @module
 */

import { didYouMean, type FieldDef, type Fields } from "@toyart/core";
import { styleErrors } from "../style_errors.ts";
import { stylePresetFields } from "../style_preset_schema.ts";

/** How a channel blends and what it holds. */
export type StyleChannelKind =
  | "scalar" // 1 float, linear lerp
  | "angle" // 1 float, degrees on a full-turn range (hue, yaw, azimuth, roll), shortest-path lerp
  | "color" // 3 floats, OKLab (L, a, b); converted to linear sRGB only when written to a uniform
  | "weight"; // 1 float, 0..1: a boolean, one enum member, or one member of an enum list

/** One channel of the Style Vector. */
export interface StyleChannel {
  /** Schema path. Enum members: "post.dof.mode=stage"; list members: "outline.targets=hazards";
   *  tuples: "animation.squashClamp.0"; families: "materials.felt.roughness". */
  readonly path: string;
  readonly kind: StyleChannelKind;
  /** Index of the first float in the vector. */
  readonly offset: number;
  /** "post.dof.tiltShift" / "post.dof.stage" for branch-local channels, else undefined. */
  readonly branch?: string;
}

/** The whole Style Vector layout. */
export interface StyleLayout {
  /** In schema-walk order; stable for a build (offsets are not persisted anywhere). */
  readonly channels: readonly StyleChannel[];
  /** Total floats. Test: <= 1024. */
  readonly size: number;
  /** Paths of discrete (string-valued) fields: fonts, musicStyle, microDetail recipes, vfx.palette,
   *  living.awakenTags, camera.projection, bake recipes, mood, id. (lighting.key.space is NOT
   *  discrete: weights.) */
  readonly discrete: readonly string[];
  /** Paths of StyleColor fields (each has a color channel and a discrete reference). */
  readonly colorRefs: readonly string[];
}

/**
 * Internal: where a channel's value comes from in a StylePreset (used by the encoder). `segments`
 * is the object path (variant case names are not segments: the case is the preset's `post.dof`
 * object itself, selected by `variantCase`).
 */
export interface StyleChannelSource {
  readonly channel: StyleChannel;
  /** Property names from the preset root down to the field. */
  readonly segments: readonly string[];
  /** The field definition the channel was generated from (the inner field for optionals). */
  readonly field: FieldDef;
  /** Enum or list member this weight stands for. */
  readonly member?: string;
  /** Element index of a range or number list. */
  readonly index?: number;
  /** Set when the channel is a variant tag weight (`post.dof.mode=<case>`). */
  readonly variantTag?: string;
  /** For branch-local channels: the variant case that must be active for the value to exist. */
  readonly variantCase?: {
    readonly segments: readonly string[];
    readonly tag: string;
    readonly name: string;
  };
  /** True when an optional object or field lies on the path (the value may be absent). */
  readonly optional: boolean;
}

/** The discrete enum of M03 (three.js keys render objects by camera type, §4.1). */
const NON_BLENDABLE_ENUMS: ReadonlySet<string> = new Set(["camera.projection"]);
/**
 * Material Family Bake Recipes (Style v3, M21 §11.1) are discrete too: a recipe names which baked
 * texture a material samples, so blends never mix two recipes; strengths blend.
 */
const BAKE_RECIPE_PATH = /^materials\.[^.]+\.bake\.recipe$/;

function isNonBlendableEnum(path: string): boolean {
  return NON_BLENDABLE_ENUMS.has(path) || BAKE_RECIPE_PATH.test(path);
}

interface WalkContext {
  readonly channels: StyleChannel[];
  readonly sources: StyleChannelSource[];
  readonly discrete: string[];
  readonly colorRefs: string[];
  offset: number;
}

interface WalkScope {
  readonly path: string;
  readonly segments: readonly string[];
  readonly branch?: string;
  readonly variantCase?: StyleChannelSource["variantCase"];
  readonly optional: boolean;
}

function addChannel(
  context: WalkContext,
  scope: WalkScope,
  path: string,
  kind: StyleChannelKind,
  field: FieldDef,
  extra: Partial<Pick<StyleChannelSource, "member" | "index" | "variantTag">> = {},
): void {
  const channel: StyleChannel = scope.branch === undefined
    ? { path, kind, offset: context.offset }
    : { path, kind, offset: context.offset, branch: scope.branch };
  context.channels.push(channel);
  context.sources.push({
    channel,
    segments: scope.segments,
    field,
    optional: scope.optional,
    ...(scope.variantCase === undefined ? {} : { variantCase: scope.variantCase }),
    ...extra,
  });
  context.offset += kind === "color" ? 3 : 1;
}

/** A degree field whose range covers a full turn (unbounded counts): its values wrap. */
function isCircularAngle(
  def: { readonly unit?: string; readonly min?: number; readonly max?: number },
): boolean {
  if (def.unit !== "deg") return false;
  return (def.max ?? Infinity) - (def.min ?? -Infinity) >= 360;
}

function walkFields(context: WalkContext, fields: Fields, scope: WalkScope): void {
  for (const [name, def] of Object.entries(fields)) {
    const path = scope.path === "" ? name : `${scope.path}.${name}`;
    walkField(context, def, { ...scope, path, segments: [...scope.segments, name] });
  }
}

function walkField(context: WalkContext, def: FieldDef, scope: WalkScope): void {
  const path = scope.path;
  switch (def.kind) {
    case "number":
    case "integer":
      addChannel(
        context,
        scope,
        path,
        def.kind === "number" && isCircularAngle(def) ? "angle" : "scalar",
        def,
      );
      return;
    case "boolean":
      addChannel(context, scope, path, "weight", def);
      return;
    case "hex":
      addChannel(context, scope, path, "color", def);
      return;
    case "color":
      addChannel(context, scope, path, "color", def);
      context.colorRefs.push(path);
      return;
    case "enum":
      if (isNonBlendableEnum(path)) {
        context.discrete.push(path);
        return;
      }
      for (const member of def.values) {
        addChannel(context, scope, `${path}=${member}`, "weight", def, { member });
      }
      return;
    case "string":
      context.discrete.push(path);
      return;
    case "literal":
      return;
    case "range":
      for (let index = 0; index < 2; index++) {
        addChannel(context, scope, `${path}.${index}`, "scalar", def, { index });
      }
      return;
    case "list":
      if (def.item.kind === "enum") {
        for (const member of def.item.values) {
          addChannel(context, scope, `${path}=${member}`, "weight", def, { member });
        }
      } else if (def.item.kind === "number") {
        for (let index = 0; index < def.maxLength; index++) {
          addChannel(context, scope, `${path}.${index}`, "scalar", def, { index });
        }
      } else {
        context.discrete.push(path);
      }
      return;
    case "object":
      walkFields(context, def.fields, scope);
      return;
    case "optional":
      walkField(context, def.field, { ...scope, optional: true });
      return;
    case "record":
      // A record without fixed keys is palette.slots: Palette Slots live in the Palette Vector.
      if (def.keys === undefined) return;
      for (const key of def.keys) {
        walkField(context, def.value, {
          ...scope,
          path: `${path}.${key}`,
          segments: [...scope.segments, key],
        });
      }
      return;
    case "variant":
      for (const name of Object.keys(def.cases)) {
        addChannel(context, scope, `${path}.${def.tag}=${name}`, "weight", def, {
          member: name,
          variantTag: def.tag,
        });
      }
      for (const [name, caseFields] of Object.entries(def.cases)) {
        const branch = `${path}.${name}`;
        const variantCase = { segments: scope.segments, tag: def.tag, name };
        for (const [fieldName, fieldDef] of Object.entries(caseFields)) {
          walkField(context, fieldDef, {
            path: `${branch}.${fieldName}`,
            segments: [...scope.segments, fieldName],
            branch,
            variantCase,
            optional: scope.optional,
          });
        }
      }
      return;
    default:
      throw new Error(`style_layout: field kind "${def.kind}" at ${path} has no channel rule`);
  }
}

function buildLayout(): { layout: StyleLayout; sources: readonly StyleChannelSource[] } {
  const context: WalkContext = {
    channels: [],
    sources: [],
    discrete: [],
    colorRefs: [],
    offset: 0,
  };
  walkFields(context, stylePresetFields, { path: "", segments: [], optional: false });
  const layout: StyleLayout = Object.freeze({
    channels: Object.freeze(context.channels.map((channel) => Object.freeze(channel))),
    size: context.offset,
    discrete: Object.freeze(context.discrete),
    colorRefs: Object.freeze(context.colorRefs),
  });
  return { layout, sources: Object.freeze(context.sources) };
}

const built = buildLayout();

/** Built once at module load from stylePresetFields. */
export const STYLE_LAYOUT: StyleLayout = built.layout;

/** Internal: per-channel value sources, aligned with `STYLE_LAYOUT.channels`. */
export const STYLE_CHANNEL_SOURCES: readonly StyleChannelSource[] = built.sources;

const offsetByPath: ReadonlyMap<string, number> = new Map(
  STYLE_LAYOUT.channels.map((channel) => [channel.path, channel.offset]),
);
const channelByPath: ReadonlyMap<string, StyleChannel> = new Map(
  STYLE_LAYOUT.channels.map((channel) => [channel.path, channel]),
);

/** Offset of a channel. Unknown path: throws TAE4010 with did-you-mean. Call once and cache. */
export function styleChannel(path: string): number {
  const offset = offsetByPath.get(path);
  if (offset === undefined) {
    throw styleErrors.unknownStyleChannel({
      path: String(path),
      candidates: didYouMean(String(path), [...offsetByPath.keys()]),
    });
  }
  return offset;
}

/** Internal: the channel record of a path, or undefined. */
export function findStyleChannel(path: string): StyleChannel | undefined {
  return channelByPath.get(path);
}
