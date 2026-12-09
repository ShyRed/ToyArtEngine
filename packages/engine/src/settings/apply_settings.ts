/**
 * Applying Local Settings to a Game, and writing Game-side changes back (M05 contract §13.2
 * "Apply" and "Write-back", §16.3).
 *
 * Every field is applied in its own `try`/`catch`: a failing field logs TAE9020, falls back to its
 * default, and the store value is corrected (saved with the next write). Write-back: every change
 * made through `input.bindings` and every `localization.setLocale` updates the store, so a
 * rebinding screen needs no settings code.
 *
 * Since M18 (§3) the accessibility fields drive engine knobs (`apply_accessibility_settings.ts`),
 * reduce motion also halves `renderer.accessibility.tiltShiftScale` and `cameraLagScale`, the
 * graphics fields include dynamic resolution and the frame rate cap, and `input.touchLayout` goes
 * to the touch glue's `setOverrides` (the {@link SettingsTouchTarget} seam).
 *
 * Internal module: the store (`settings_store.ts`) creates one applier per attached Game.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { BINDING_PRESETS, type Haptics, type Input, type TouchLayoutSettings } from "@toyart/input";
import type { QualityLevel, Renderer } from "@toyart/render";
import type { StyleLayer, StyleState } from "@toyart/style";
import { type UiRuntime, type UiRuntimeInternal, uiRuntimeInternal } from "@toyart/ui";
import { engineErrors } from "../engine_errors.ts";
import { REDUCE_MOTION_LAYER } from "../glue/reduce_motion.ts";
import {
  accessibilityFieldAppliers,
  type AccessibilitySettingsTargets,
} from "./apply_accessibility_settings.ts";
import { audioFieldAppliers, type AudioSettingsTargets } from "./apply_audio_settings.ts";
import { graphicsFieldAppliers } from "./apply_graphics_settings.ts";
import type { FieldApplier } from "./settings_field_applier.ts";
import { DEFAULT_SETTINGS, type SettingsDocument } from "./settings_format.ts";
import type { SettingsPatch } from "./settings_store.ts";

export type { SettingsAudioTarget, SettingsCaptionsTarget } from "./apply_audio_settings.ts";
export type { SettingsGameLink, SettingsGameTargets } from "./apply_accessibility_settings.ts";

/**
 * The touch glue as the applier sees it (M18 §3, §12.4): `input.touchLayout` changes re-lay the
 * Touch Controls. The engine's touch glue provides it; without it the field applies nothing (the
 * touch runtime reads the stored value when it mounts).
 */
export interface SettingsTouchTarget {
  setOverrides(settings: TouchLayoutSettings): void;
}

/** The `(prefers-reduced-motion: reduce)` media query as the applier reads it. */
export interface ReducedMotionQuery {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

/**
 * What the store applies settings to (`SettingsStoreInternal.attach`, M05 §20.2). M14 §15 adds the
 * optional `audio` target (Bus volumes, mono) and `captions` target (subtitle options, Sound Cue
 * Indicators) of {@link AudioSettingsTargets}; without them those fields apply nothing.
 */
export interface SettingsTarget
  extends AudioSettingsTargets, Omit<AccessibilitySettingsTargets, "renderer" | "input"> {
  readonly ui: UiRuntime;
  /** The Game's input; the runtime's `assertRoutingChangeAllowed` and `options.presets` are used when present. */
  readonly input: Input;
  readonly haptics: Haptics;
  readonly style: StyleState;
  /**
   * Browser Games: Quality Preset, camera shake and (M16 §17.4) resolution scale. Headless Games
   * pass none.
   */
  readonly renderer?:
    & Pick<Renderer, "quality" | "autoQuality" | "setQuality" | "shakeScale" | "resolutionScale">
    & Partial<Pick<Renderer, "accessibility" | "dynamicResolution">>;
  /** Since M18: the touch glue (`input.touchLayout`). */
  readonly touch?: SettingsTouchTarget;
  /** True when the page URL carried `?quality=`: at attach the stored choice is not applied (URL > stored). */
  readonly qualityFromUrl?: boolean;
  /** Default: `matchMedia("(prefers-reduced-motion: reduce)")` when it exists; null = never reduced. */
  readonly reducedMotionQuery?: ReducedMotionQuery | null;
}

/** What the applier needs from the store. */
export interface SettingsApplierHost {
  /** The current settings. */
  value(): Readonly<SettingsDocument>;
  /** Commits a Game-side change without re-applying it (write-back). */
  writeBack(patch: SettingsPatch): void;
}

/** One attached Game. */
export interface SettingsApplier {
  readonly target: SettingsTarget;
  /** Applies every field (attach, another tab's change); returns the corrections, or null. */
  applyAll(document: Readonly<SettingsDocument>): SettingsPatch | null;
  /** Applies the fields that differ between the two documents; returns the corrections, or null. */
  applyChanges(
    previous: Readonly<SettingsDocument>,
    next: Readonly<SettingsDocument>,
  ): SettingsPatch | null;
  /** TAE3017 inside Tick phases (a patch touching `input`). */
  assertInputChangeAllowed(operation: string): void;
  /**
   * Picks up a locale change the localization did not announce, and applies the fields that waited
   * for the Game handle (called once per Frame).
   */
  sync(): void;
  /** Resolves when the lazily applied parts of the last change (Colour Vision Layer) are in place. */
  settled(): Promise<void>;
  dispose(): void;
}

/** The runtime members of `input` the applier uses when they exist (the InputRuntime seams). */
interface InputSeams {
  readonly options?: { readonly presets?: Readonly<Record<string, unknown>> };
  assertRoutingChangeAllowed?(operation: string): void;
}

/** Depth-of-field blur and camera lag scale while motion is reduced (M18 §13.4). */
const REDUCED_MOTION_SCALE = 0.5;

/** Canonical comparison of field values (strings, numbers, records of string lists). */
function sameValue(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);
}

/** Deep-merges correction patches (input/accessibility key by key). */
function mergePatches(into: Record<string, unknown>, patch: SettingsPatch): void {
  for (const [key, value] of Object.entries(patch)) {
    const existing = into[key];
    into[key] = typeof existing === "object" && existing !== null && typeof value === "object" &&
        value !== null
      ? { ...existing, ...value }
      : value;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The default reduced-motion query, or null outside browsers. */
function defaultReducedMotionQuery(): ReducedMotionQuery | null {
  const media = (globalThis as { matchMedia?: (query: string) => ReducedMotionQuery }).matchMedia;
  return typeof media === "function" ? media("(prefers-reduced-motion: reduce)") : null;
}

/** Creates the applier of one Game and installs the write-back listeners. */
export function createSettingsApplier(
  target: SettingsTarget,
  host: SettingsApplierHost,
): SettingsApplier {
  const log = getLogger("engine");
  const input = target.input as Input & InputSeams;
  const { ui, renderer } = target;
  const query = target.reducedMotionQuery === undefined
    ? defaultReducedMotionQuery()
    : target.reducedMotionQuery;
  const qualityAtAttach = renderer === undefined
    ? null
    : { level: renderer.quality, auto: renderer.autoQuality };
  let applying = 0;
  let ownLayer: StyleLayer | null = null;

  const presetNames = new Set<string>([
    "default",
    ...Object.keys(BINDING_PRESETS),
    ...Object.keys(input.options?.presets ?? {}),
  ]);

  const setReducedMotion = (on: boolean) => {
    if (on && ownLayer === null) {
      const foreign = target.style.layers().some((layer) => layer.id === REDUCE_MOTION_LAYER);
      if (!foreign) ownLayer = target.style.push(REDUCE_MOTION_LAYER);
    } else if (!on && ownLayer !== null) {
      ownLayer.release();
      ownLayer = null;
    }
    // The composed runtime carries its internal seams itself; test doubles provide the method.
    const seams = ui as UiRuntime & Partial<Pick<UiRuntimeInternal, "setReduceMotion">>;
    if (typeof seams.setReduceMotion === "function") seams.setReduceMotion(on);
    else uiRuntimeInternal(ui).setReduceMotion(on);
    // M18 §13.4: less depth-of-field blur and less camera lag.
    const knobs = renderer?.accessibility;
    if (knobs !== undefined) {
      knobs.tiltShiftScale = on ? REDUCED_MOTION_SCALE : 1;
      knobs.cameraLagScale = on ? REDUCED_MOTION_SCALE : 1;
    }
  };
  const accessibility = accessibilityFieldAppliers(target);

  const fields: readonly FieldApplier[] = [
    {
      field: "locale",
      read: (document) => document.locale,
      apply(value, initial) {
        if (value !== undefined) ui.localization.setLocale(value as string);
        else if (!initial) ui.localization.setLocale(null);
      },
      reset: { locale: null },
    },
    {
      field: "theme",
      read: (document) => document.theme,
      apply(value) {
        const theme = value as string;
        if (!ui.theme.isKnownSource(theme)) throw new Error(`unknown Style Preset "${theme}"`);
        ui.theme.setSource(theme);
      },
      reset: { theme: DEFAULT_SETTINGS.theme },
    },
    {
      field: "quality",
      read: (document) => document.quality,
      apply(value, initial) {
        if (renderer === undefined || (initial && target.qualityFromUrl === true)) return;
        if (value === undefined) {
          if (initial || qualityAtAttach === null) return;
          renderer.autoQuality = qualityAtAttach.auto;
          if (!qualityAtAttach.auto) void renderer.setQuality(qualityAtAttach.level);
        } else if (value === "auto") {
          renderer.autoQuality = true;
        } else {
          renderer.autoQuality = false;
          renderer.setQuality(value as QualityLevel).catch((error) =>
            log.warn(
              engineErrors.staleSettingsValue({ field: "quality", reason: messageOf(error) }),
            )
          );
        }
      },
      reset: { quality: null },
    },
    {
      // The overrides and the name of the preset they came from are applied together, so
      // `input.bindings.preset` reads the stored name after a reload.
      field: "input.bindings",
      read: (document) => ({ bindings: document.input.bindings, preset: document.input.preset }),
      apply(value) {
        const stored = value as {
          readonly bindings: Readonly<Record<string, readonly string[]>>;
          readonly preset: string;
        };
        const knownPreset = presetNames.has(stored.preset);
        if (!knownPreset) {
          log.warn(engineErrors.staleSettingsValue({
            field: "input.preset",
            reason: `unknown Binding Preset "${String(stored.preset)}"`,
          }));
        }
        input.bindings.load(stored.bindings, { preset: knownPreset ? stored.preset : "default" });
        const applied = input.bindings.overrides();
        // Entries load() skipped (TAE3015, TAE3012, ...) are dropped from the store.
        const correction: { bindings?: Record<string, readonly string[]>; preset?: string } = {};
        if (!sameValue(applied, stored.bindings)) correction.bindings = { ...applied };
        if (!knownPreset) correction.preset = DEFAULT_SETTINGS.input.preset;
        return Object.keys(correction).length === 0 ? undefined : { input: correction };
      },
      reset: { input: { bindings: {}, preset: DEFAULT_SETTINGS.input.preset } },
    },
    {
      field: "input.gamepadGlyphs",
      read: (document) => document.input.gamepadGlyphs,
      apply: (value) => void (ui.glyphs.gamepadStyle = value as "position" | "numbered"),
      reset: { input: { gamepadGlyphs: DEFAULT_SETTINGS.input.gamepadGlyphs } },
    },
    {
      field: "input.hapticsIntensity",
      read: (document) => document.input.hapticsIntensity,
      apply: (value) => void (target.haptics.intensity = value as number),
      reset: { input: { hapticsIntensity: DEFAULT_SETTINGS.input.hapticsIntensity } },
    },
    {
      field: "accessibility.reduceMotion",
      read: (document) => document.accessibility.reduceMotion,
      apply: (value) =>
        setReducedMotion(value === "on" || (value === "system" && !!query?.matches)),
      reset: { accessibility: { reduceMotion: DEFAULT_SETTINGS.accessibility.reduceMotion } },
    },
    {
      field: "accessibility.readableFont",
      read: (document) => document.accessibility.readableFont,
      apply: (value) => void (ui.theme.readableFont = value as boolean),
      reset: { accessibility: { readableFont: DEFAULT_SETTINGS.accessibility.readableFont } },
    },
    {
      field: "accessibility.cameraShake",
      read: (document) => document.accessibility.cameraShake,
      apply(value) {
        if (renderer !== undefined) renderer.shakeScale = value as number;
      },
      reset: { accessibility: { cameraShake: DEFAULT_SETTINGS.accessibility.cameraShake } },
    },
    {
      field: "input.touchLayout",
      read: (document) => document.input.touchLayout,
      apply: (value) => target.touch?.setOverrides(value as TouchLayoutSettings),
      reset: { input: { touchLayout: DEFAULT_SETTINGS.input.touchLayout } },
    },
    ...accessibility.fields,
    ...audioFieldAppliers(target),
    ...graphicsFieldAppliers(renderer, accessibility.linked),
  ];

  /** Applies one field; on failure logs TAE9020, applies the default and returns the correction. */
  const applyField = (
    field: FieldApplier,
    document: Readonly<SettingsDocument>,
    initial: boolean,
  ): SettingsPatch | null => {
    try {
      return field.apply(field.read(document), initial) ?? null;
    } catch (error) {
      log.warn(engineErrors.staleSettingsValue({ field: field.field, reason: messageOf(error) }));
      try {
        field.apply(field.read(DEFAULT_SETTINGS), initial);
      } catch {
        // The default could not be applied either; the Game keeps its current value.
      }
      return field.reset;
    }
  };

  const applyFields = (
    document: Readonly<SettingsDocument>,
    initial: boolean,
    changed: (field: FieldApplier) => boolean,
  ): SettingsPatch | null => {
    const corrections: Record<string, unknown> = {};
    let corrected = false;
    applying += 1;
    try {
      for (const field of fields) {
        if (!changed(field)) continue;
        const correction = applyField(field, document, initial);
        if (correction !== null) {
          mergePatches(corrections, correction);
          corrected = true;
        }
      }
    } finally {
      applying -= 1;
    }
    return corrected ? corrections as SettingsPatch : null;
  };

  /** Applies one field from the current document (fields that waited for the Game handle). */
  const applyCurrent = (field: FieldApplier) => {
    const correction = applyField(field, host.value(), false);
    if (correction !== null) host.writeBack(correction);
  };
  const onRoomChange = () => applyCurrent(accessibility.gameSpeed);
  const sync = () => {
    syncLocale();
    accessibility.linked.sync(applyCurrent, onRoomChange);
    accessibility.syncSlots(); // Hold to Toggle for Local Players who joined
  };

  const syncLocale = () => {
    if (applying > 0) return;
    const localization = ui.localization;
    const wanted = localization.followsBrowser ? undefined : localization.requested;
    if (wanted !== host.value().locale) host.writeBack({ locale: wanted ?? null });
  };
  const onBindingsChange = () => {
    if (applying > 0) return;
    host.writeBack({
      input: { bindings: input.bindings.overrides(), preset: input.bindings.preset },
    });
  };
  const onMediaChange = () => {
    const document = host.value();
    if (document.accessibility.reduceMotion !== "system") return;
    const reduceMotion = fields.find((field) => field.field === "accessibility.reduceMotion")!;
    applyField(reduceMotion, document, false);
  };

  const removeBindings = input.bindings.onChange(onBindingsChange);
  const removeLocale = ui.localization.onChange(syncLocale);
  query?.addEventListener("change", onMediaChange);

  return {
    target,
    applyAll: (document) => applyFields(document, true, () => true),
    applyChanges: (previous, next) =>
      applyFields(next, false, (field) => !sameValue(field.read(previous), field.read(next))),
    assertInputChangeAllowed(operation) {
      input.assertRoutingChangeAllowed?.(operation);
    },
    sync,
    settled: () => accessibility.settled(),
    dispose() {
      accessibility.dispose();
      removeBindings();
      removeLocale();
      query?.removeEventListener("change", onMediaChange);
      if (ownLayer !== null && !ownLayer.released) ownLayer.release();
      ownLayer = null;
    },
  };
}
