/**
 * Migrations of the `stylePreset` Data Document format (M14 contract §13).
 *
 * v1 -> v2: the Style Preset goes to `version` 2 and its Audio Feel gains `listener`,
 * `stereoWidth`, `sfx.pitchSemitones` and `sfx.roles`, filled with the Diorama values. The values
 * are written out here (not read from the shipped preset) so the migration never changes when the
 * shipped presets are retuned.
 *
 * v2 -> v3 (M21 contract §4.3): the Style Preset goes to `version` 3 and gains a single empty
 * Lighting Mood `default`, shafts at strength 0, the environment light at 0/0, `fog.skyAmount` 0
 * and a `none` bake on every Material Family: a migrated custom preset looks exactly as it did.
 *
 * v3 -> v4 (M22 contract §15.3): the Style Preset goes to `version` 4 and its Audio Feel roles
 * gain the UI sound roles `uiMove`, `uiBack`, `uiOpen` and `uiClose` with the engine defaults
 * (roles already present are kept).
 *
 * @module
 */

/** The Audio Feel fields Style Preset v2 added, with the Diorama values of M14 §13. */
export const AUDIO_FEEL_V2_DEFAULTS: {
  readonly listener: "target";
  readonly stereoWidth: number;
  readonly sfx: {
    readonly pitchSemitones: number;
    readonly roles: Readonly<Record<string, string>>;
  };
} = Object.freeze({
  listener: "target",
  stereoWidth: 1,
  sfx: Object.freeze({
    pitchSemitones: 0,
    roles: Object.freeze({
      jump: "sfx.boing",
      land: "sfx.feltThump",
      footstep: "sfx.feltThump",
      pickup: "sfx.plink",
      bump: "sfx.bonk",
      hurt: "sfx.hurt",
      uiConfirm: "sfx.uiClick",
      uiHover: "sfx.uiTick",
    }),
  }),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A Style Preset of `version` 1 as `version` 2: the missing Audio Feel fields get the Diorama
 * values (fields already present are kept). Pure: returns a new object. Anything that is not an
 * object is returned unchanged (validation reports it).
 */
export function upgradeStylePresetV1(preset: unknown): unknown {
  if (!isRecord(preset)) return preset;
  const audio = isRecord(preset.audio) ? preset.audio : {};
  const sfx = isRecord(audio.sfx) ? audio.sfx : {};
  const roles = isRecord(sfx.roles) ? sfx.roles : {};
  return {
    ...preset,
    version: 2,
    audio: {
      ...audio,
      listener: audio.listener ?? AUDIO_FEEL_V2_DEFAULTS.listener,
      stereoWidth: audio.stereoWidth ?? AUDIO_FEEL_V2_DEFAULTS.stereoWidth,
      sfx: {
        ...sfx,
        pitchSemitones: sfx.pitchSemitones ?? AUDIO_FEEL_V2_DEFAULTS.sfx.pitchSemitones,
        roles: { ...AUDIO_FEEL_V2_DEFAULTS.sfx.roles, ...roles },
      },
    },
  };
}

/** The Style Preset v3 values a v2 preset gets (M21 §4.3): every new look switched off. */
export const STYLE_PRESET_V3_DEFAULTS: {
  readonly mood: "default";
  readonly shafts: {
    readonly strength: number;
    readonly color: string;
    readonly decay: number;
    readonly length: number;
    readonly motes: number;
  };
  readonly environment: { readonly intensity: number; readonly reflection: number };
  readonly skyAmount: number;
  readonly bake: {
    readonly recipe: "none";
    readonly strength: number;
    readonly normalStrength: number;
    readonly tileM: number;
  };
} = Object.freeze({
  mood: "default",
  shafts: Object.freeze({ strength: 0, color: "#FFF2D0", decay: 0.95, length: 0.5, motes: 0 }),
  environment: Object.freeze({ intensity: 0, reflection: 0 }),
  skyAmount: 0,
  bake: Object.freeze({ recipe: "none", strength: 0, normalStrength: 0, tileM: 1 }),
});

/**
 * A Style Preset of `version` 2 as `version` 3 (see the module doc). Fields already present are
 * kept. Pure: returns a new object. Anything that is not an object is returned unchanged
 * (validation reports it).
 */
export function upgradeStylePresetV2(preset: unknown): unknown {
  if (!isRecord(preset)) return preset;
  const defaults = STYLE_PRESET_V3_DEFAULTS;
  const lighting = isRecord(preset.lighting) ? preset.lighting : {};
  const fog = isRecord(preset.fog) ? preset.fog : {};
  const materials = isRecord(preset.materials) ? preset.materials : undefined;
  const moods = isRecord(preset.moods) ? preset.moods : { [defaults.mood]: {} };
  return {
    ...preset,
    version: 3,
    mood: preset.mood ?? defaults.mood,
    moods,
    shafts: { ...defaults.shafts, ...(isRecord(preset.shafts) ? preset.shafts : {}) },
    lighting: { ...lighting, environment: lighting.environment ?? { ...defaults.environment } },
    fog: { ...fog, skyAmount: fog.skyAmount ?? defaults.skyAmount },
    ...(materials === undefined ? {} : { materials: withDefaultBakes(materials) }),
  };
}

/** Every Material Family entry with a `none` bake where it has none. */
function withDefaultBakes(materials: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [family, entry] of Object.entries(materials)) {
    result[family] = isRecord(entry) && entry.bake === undefined
      ? { ...entry, bake: { ...STYLE_PRESET_V3_DEFAULTS.bake } }
      : entry;
  }
  return result;
}

/** The UI sound roles Style Preset v4 adds, with the engine defaults of M22 §15.3 (TUNED). */
export const UI_SOUND_ROLE_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  uiMove: "sfx.uiTick",
  uiBack: "sfx.plasticClick",
  uiOpen: "sfx.pop",
  uiClose: "sfx.whoosh",
});

/**
 * A Style Preset of `version` 3 as `version` 4: the Audio Feel roles gain the UI sound roles
 * (roles already present are kept). Pure: returns a new object. Anything that is not an object is
 * returned unchanged (validation reports it).
 */
export function upgradeStylePresetV3(preset: unknown): unknown {
  if (!isRecord(preset)) return preset;
  const audio = isRecord(preset.audio) ? preset.audio : {};
  const sfx = isRecord(audio.sfx) ? audio.sfx : {};
  const roles = isRecord(sfx.roles) ? sfx.roles : {};
  return {
    ...preset,
    version: 4,
    audio: { ...audio, sfx: { ...sfx, roles: { ...UI_SOUND_ROLE_DEFAULTS, ...roles } } },
  };
}

/** One step of the `stylePreset` format (structurally a `DocumentMigration` of `@toyart/assets`). */
export interface StylePresetDocumentMigration {
  readonly from: number;
  readonly doc: string;
  migrate(body: Record<string, unknown>): Record<string, unknown>;
}

/** The `stylePreset` document migrations, in order. */
export const STYLE_PRESET_DOCUMENT_MIGRATIONS: readonly StylePresetDocumentMigration[] = Object
  .freeze([
    {
      from: 1,
      doc:
        "Style Preset version 2: Audio Feel gains listener, stereoWidth, sfx.pitchSemitones and sfx.roles (Diorama values).",
      migrate: (body: Record<string, unknown>) => ({
        ...body,
        preset: upgradeStylePresetV1(body.preset),
      }),
    },
    {
      from: 2,
      doc:
        'Style Preset version 3: one empty Lighting Mood "default", shafts, environment light, fog.skyAmount and Material Family bakes, all off.',
      migrate: (body: Record<string, unknown>) => ({
        ...body,
        preset: upgradeStylePresetV2(body.preset),
      }),
    },
    {
      from: 3,
      doc:
        "Style Preset version 4: Audio Feel roles gain the UI sound roles uiMove, uiBack, uiOpen and uiClose (engine defaults).",
      migrate: (body: Record<string, unknown>) => ({
        ...body,
        preset: upgradeStylePresetV3(body.preset),
      }),
    },
  ]);
