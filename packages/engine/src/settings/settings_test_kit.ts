/**
 * Test doubles for the settings tests: a recording `SettingsTarget` (ui localization, theme and
 * Glyphs, input Bindings, style layers, haptics, renderer) and recording storages, so the store and
 * the applier are tested without a Game or a DOM.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import { inputErrors } from "@toyart/input";
import type { ReducedMotionQuery, SettingsTarget } from "./apply_settings.ts";
import type { SettingsStorage } from "./settings_storage.ts";

/** Default Bindings of the fake input. */
const DEFAULTS: Readonly<Record<string, readonly string[]>> = {
  jump: ["Space", "Gamepad.South"],
  interact: ["KeyE", "Gamepad.West"],
  dash: ["ShiftLeft", "Gamepad.East"],
};

/** A fake target plus what it recorded. */
export interface FakeTarget {
  readonly target: SettingsTarget;
  readonly calls: string[];
  /** The current Bindings of the fake input. */
  readonly bindings: Map<string, readonly string[]>;
  /** Simulates a Tick phase for TAE3017. */
  inTick: boolean;
  readonly state: {
    locale: string;
    requested: string;
    followsBrowser: boolean;
    theme: string;
    readableFont: boolean;
    gamepadStyle: string;
    reduceMotion: boolean;
    layerPushed: boolean;
    intensity: number;
    quality: string;
    autoQuality: boolean;
    shakeScale: number;
    resolutionScale: number;
    preset: string;
  };
  /** Changes the locale without notifying listeners (the sync path). */
  setLocaleSilently(locale: string | null): void;
  readonly query: FakeQuery;
}

/** A reduced-motion media query whose `matches` tests set. */
export interface FakeQuery extends ReducedMotionQuery {
  matches: boolean;
  /** Sets `matches` and fires `change`. */
  set(matches: boolean): void;
}

/** Options of fakeTarget. */
export interface FakeTargetOptions {
  readonly renderer?: boolean;
  readonly qualityFromUrl?: boolean;
  /** Game presets of the fake input runtime. */
  readonly presets?: readonly string[];
  /** Make `haptics.intensity` throw on write. */
  readonly brokenHaptics?: boolean;
}

/** A recording SettingsTarget. */
export function fakeTarget(options: FakeTargetOptions = {}): FakeTarget {
  const calls: string[] = [];
  const bindings = new Map(Object.entries(DEFAULTS));
  const bindingListeners = new Set<() => void>();
  const localeListeners = new Set<() => void>();
  const queryListeners = new Set<() => void>();
  const state: FakeTarget["state"] = {
    locale: "en",
    requested: "en",
    followsBrowser: true,
    theme: "style",
    readableFont: false,
    gamepadStyle: "position",
    reduceMotion: false,
    layerPushed: false,
    intensity: 1,
    quality: "high",
    autoQuality: false,
    shakeScale: 1,
    resolutionScale: 1,
    preset: "default",
  };
  const fake = { inTick: false } as { inTick: boolean };
  const guard = (operation: string) => {
    if (fake.inTick) throw inputErrors.inputChangeInsideTick({ operation, phase: "tick" });
  };
  const changed = () => {
    for (const listener of [...bindingListeners]) listener();
  };
  const setLocale = (locale: string | null) => {
    state.followsBrowser = locale === null;
    state.requested = locale ?? "en";
    state.locale = ["en", "de"].includes(state.requested) ? state.requested : "en";
  };
  const query: FakeQuery = {
    matches: false,
    set(matches) {
      query.matches = matches;
      for (const listener of [...queryListeners]) listener();
    },
    addEventListener: (_type, listener) => void queryListeners.add(listener),
    removeEventListener: (_type, listener) => void queryListeners.delete(listener),
  };
  const ui = {
    localization: {
      get locale() {
        return state.locale;
      },
      get requested() {
        return state.requested;
      },
      get followsBrowser() {
        return state.followsBrowser;
      },
      setLocale(locale: string | null) {
        calls.push(`setLocale:${locale}`);
        setLocale(locale);
        for (const listener of [...localeListeners]) listener();
      },
      onChange(listener: () => void) {
        localeListeners.add(listener);
        return () => localeListeners.delete(listener);
      },
    },
    theme: {
      isKnownSource: (name: string) => ["style", "diorama", "storybook"].includes(name),
      setSource(source: string) {
        calls.push(`theme:${source}`);
        state.theme = source;
      },
      get readableFont() {
        return state.readableFont;
      },
      set readableFont(value: boolean) {
        state.readableFont = value;
      },
    },
    glyphs: {
      get gamepadStyle() {
        return state.gamepadStyle;
      },
      set gamepadStyle(value: string) {
        state.gamepadStyle = value;
      },
    },
    setReduceMotion(on: boolean) {
      state.reduceMotion = on;
    },
  };
  const control = {
    get preset() {
      return state.preset;
    },
    of: (target: string) => bindings.get(target)!,
    load(
      overrides: Readonly<Record<string, readonly string[]>>,
      loadOptions?: { readonly preset?: string },
    ) {
      guard("input.bindings.load()");
      calls.push("bindings.load");
      state.preset = loadOptions?.preset ?? "default";
      for (const [target, list] of Object.entries(DEFAULTS)) bindings.set(target, list);
      for (const [target, list] of Object.entries(overrides)) {
        if (!bindings.has(target)) continue; // TAE3015 in the real control
        if (list.some((entry) => entry.startsWith("2d:"))) continue; // wrong dimension
        bindings.set(target, [...list]);
      }
      changed();
    },
    overrides() {
      const result: Record<string, readonly string[]> = {};
      for (const [target, list] of bindings) {
        if (JSON.stringify(list) !== JSON.stringify(DEFAULTS[target])) result[target] = list;
      }
      return result;
    },
    rebind(target: string, binding: string) {
      guard("input.bindings.rebind()");
      bindings.set(target, [binding, ...bindings.get(target)!.slice(1)]);
      changed();
      return { applied: true, resolved: [] };
    },
    applyPreset(name: string) {
      state.preset = name;
      changed();
    },
    onChange(listener: () => void) {
      bindingListeners.add(listener);
      return () => bindingListeners.delete(listener);
    },
  };
  const input = {
    bindings: control,
    assertRoutingChangeAllowed: guard,
    options: { presets: Object.fromEntries((options.presets ?? []).map((name) => [name, {}])) },
  };
  const style = {
    layers: () => state.layerPushed ? [{ id: "reduceMotion" }] : [],
    push(id: string) {
      calls.push(`push:${id}`);
      state.layerPushed = true;
      const layer = {
        id,
        released: false,
        release() {
          calls.push(`release:${id}`);
          layer.released = true;
          state.layerPushed = false;
        },
      };
      return layer;
    },
  };
  const haptics = {
    get intensity() {
      return state.intensity;
    },
    set intensity(value: number) {
      if (options.brokenHaptics) throw new Error("no haptics");
      state.intensity = value;
    },
  };
  const renderer = {
    get quality() {
      return state.quality;
    },
    get autoQuality() {
      return state.autoQuality;
    },
    set autoQuality(value: boolean) {
      state.autoQuality = value;
    },
    get shakeScale() {
      return state.shakeScale;
    },
    set shakeScale(value: number) {
      state.shakeScale = value;
    },
    get resolutionScale() {
      return state.resolutionScale;
    },
    set resolutionScale(value: number) {
      calls.push(`resolutionScale:${value}`);
      state.resolutionScale = value;
    },
    setQuality(level: string) {
      calls.push(`setQuality:${level}`);
      state.quality = level;
      return Promise.resolve();
    },
  };
  const target = {
    ui,
    input,
    haptics,
    style,
    reducedMotionQuery: query,
    qualityFromUrl: options.qualityFromUrl,
    ...(options.renderer === false ? {} : { renderer }),
  } as unknown as SettingsTarget;
  return {
    target,
    calls,
    bindings,
    get inTick() {
      return fake.inTick;
    },
    set inTick(value: boolean) {
      fake.inTick = value;
    },
    state,
    setLocaleSilently: setLocale,
    query,
  };
}

/** A memory storage that records writes and can be told to throw. */
export interface RecordingStorage extends SettingsStorage {
  readonly values: Map<string, string>;
  readonly writes: string[];
}

/** A recording memory storage (persistent unless told otherwise). */
export function recordingStorage(
  initial: Readonly<Record<string, string>> = {},
  persistent = true,
): RecordingStorage {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    values,
    writes,
    persistent,
    get: (key) => values.get(key) ?? null,
    set(key, text) {
      writes.push(key);
      values.set(key, text);
    },
    remove: (key) => void values.delete(key),
  };
}

/** A Web Storage double; `throws` makes every access throw (private mode, quota). */
export function webStorage(throws = false): Storage {
  const values = new Map<string, string>();
  const check = () => {
    if (throws) throw new DOMException("blocked", "SecurityError");
  };
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem(key: string) {
      check();
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      check();
      values.set(key, value);
    },
    removeItem(key: string) {
      check();
      values.delete(key);
    },
  } as Storage;
}
