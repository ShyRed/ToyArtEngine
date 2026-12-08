/**
 * Local Settings: the `settings` Resource (`game.settings`, CORE-18, M05 contract §13.2, ADR 0053).
 *
 * One `settings` Data Document, loaded synchronously when the Resource is created (before the
 * first Frame), migrated and validated per unit (`settings_read.ts`), applied to the Game once it
 * is attached (`apply_settings.ts`), and written back canonical at most once per Frame (System
 * `engine.settingsSave`, and `pagehide`). A newer stored `formatVersion` is never overwritten.
 *
 * Another tab's change (`storage` event) is re-read and re-applied; this tab's next save writes its
 * full document again (last writer wins).
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import { getLogger, type ValidationProblem } from "@toyart/core";
import type { QualityLevel } from "@toyart/render";
import { engineErrors } from "../engine_errors.ts";
import {
  createSettingsApplier,
  type SettingsApplier,
  type SettingsTarget,
} from "./apply_settings.ts";
import { DEFAULT_SETTINGS, type SettingsDocument } from "./settings_format.ts";
import { checkSettingsDocument, readSettingsText } from "./settings_read.ts";
import { readAccountSettings } from "./settings_adopt.ts";
import { netErrors } from "@toyart/net";
import type { SettingsStorage } from "./settings_storage.ts";

export type { SettingsStorage } from "./settings_storage.ts";
export { localSettingsStorage, memorySettingsStorage } from "./settings_storage.ts";
export type { ReducedMotionQuery, SettingsTarget } from "./apply_settings.ts";

/** A deep partial of SettingsDocument without type/formatVersion: objects merge key by key; arrays, records (`bindings`, `game`) and scalars replace. */
export type DeepPartial<T> = T extends readonly unknown[] ? T
  : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> }
  : T;

/** A settings change for `settings.update`. */
export type SettingsPatch =
  & {
    readonly [
      K in Exclude<keyof SettingsDocument, "type" | "formatVersion" | "locale" | "quality">
    ]?: DeepPartial<SettingsDocument[K]>;
  }
  & {
    /** A locale, or null to remove it (follow the browser again). */
    readonly locale?: string | null;
    /** A Quality Preset or "auto", or null to remove the Player's choice (follow the Game again). */
    readonly quality?: "auto" | QualityLevel | null;
  };

/** The `settings` Resource (`game.settings`). */
export interface SettingsStore {
  /** Current settings (frozen). */
  readonly value: Readonly<SettingsDocument>;
  /** Increments on every change of `value` (update, reset, setGame, write-back, another tab). */
  readonly version: number;
  /** True when the storage persists across reloads and this session may write it (false after a newer stored version). */
  readonly persistent: boolean;
  /** The storage key ("toyart.<project name or 'game'>.settings"). */
  readonly key: string;
  /**
   * Merges, validates (TAE9013 with every problem), applies to the Game and schedules a save (end of
   * Frame). A patch touching `input` inside a Tick phase throws TAE3017 before anything changes.
   */
  update(patch: SettingsPatch): void;
  /** Back to defaults: one section or all. */
  reset(section?: "input" | "accessibility" | "audio" | "all"): void;
  /** Sets (string) or deletes (null) one Game value. */
  setGame(key: string, value: string | null): void;
  /** Called with the new value after every change of `version`; returns the unsubscribe function. */
  onChange(listener: (value: Readonly<SettingsDocument>) => void): () => void;
}

/** The engine-facing seams of the store (M05 §20.2). */
export interface SettingsStoreInternal extends SettingsStore {
  /**
   * Connects the store to the Game it applies to and applies every field (createGame, after the
   * Plugins exist). Attaching a target with the same objects in every member again is a no-op;
   * any other target (another renderer, audio or captions target too, M16 §17.4) replaces the
   * previous one and is applied in full.
   */
  attach(game: SettingsTarget): void;
  /**
   * Writes the canonical text when a change is pending (System `engine.settingsSave`, `pagehide`);
   * a no-op while this session may not write (a newer stored version). Memory storage is written
   * too, so two Games sharing one memory storage behave like a reload.
   */
  flushToStorage(): void;
  /**
   * Resolves when the lazily applied parts of the last change are in place (M18: the Colour Vision
   * Layer loads on first use). Tests and automation await it.
   */
  settled(): Promise<void>;
  /**
   * Applies the Account's copy of the settings document (M06 §13.3): the same read pipeline as a
   * local load, then applied and marked for local write-back; true when adopted. Unusable text
   * changes nothing, logs TAE8004 and returns false.
   */
  adopt(text: string, source: "account"): boolean;
  /** Teardown: write-back listeners, the reduced-motion layer, the storage watch and `pagehide`. */
  dispose(): void;
}

/** Options of createSettingsStore. */
export interface SettingsStoreOptions {
  readonly storage: SettingsStorage;
  readonly key: string;
}

/**
 * Merges `patch` over `base` (objects key by key, `audio.volumes` Bus by Bus and
 * `input.touchLayout` field by field; records, arrays and scalars replace; null removes).
 */
function merge(base: Readonly<SettingsDocument>, patch: SettingsPatch): Record<string, unknown> {
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (key === "audio" && isObject(value)) {
      const volumes = (value as { readonly volumes?: unknown }).volumes;
      next.audio = {
        ...base.audio,
        ...value,
        volumes: isObject(volumes)
          ? { ...base.audio.volumes, ...volumes }
          : (volumes ?? base.audio.volumes),
      };
    } else if (key === "input" && isObject(value)) {
      const touchLayout = (value as { readonly touchLayout?: unknown }).touchLayout;
      next.input = {
        ...base.input,
        ...value,
        touchLayout: isObject(touchLayout)
          ? { ...base.input.touchLayout, ...touchLayout }
          : (touchLayout ?? base.input.touchLayout),
      };
    } else if ((key === "accessibility" || key === "graphics") && isObject(value)) {
      next[key] = { ...(base[key] as object), ...(value as object) };
    } else next[key] = value;
  }
  return next;
}

/** True when both targets hold the same objects in every member (`attach` is then a no-op). */
function sameTarget(a: SettingsTarget, b: SettingsTarget): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (a[key as keyof SettingsTarget] !== b[key as keyof SettingsTarget]) return false;
  }
  return true;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The window-like target of `pagehide` (globalThis in browsers). */
interface PageEvents {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

/** Creates the `settings` Resource: loads the stored text now (never throwing, I11). */
export function createSettingsStore(options: SettingsStoreOptions): SettingsStoreInternal {
  const { storage, key } = options;
  const log = getLogger("engine");
  const listeners = new Set<(value: Readonly<SettingsDocument>) => void>();
  let writable = true;
  let dirty = false;
  let version = 0;
  let applier: SettingsApplier | null = null;

  /** Steps 2–4 of the load (§13.2): read, log, keep rejected text under `.broken`. */
  const read = (text: string | null): Readonly<SettingsDocument> => {
    const result = readSettingsText(text);
    if (result.rejected !== null) {
      log.warn(engineErrors.storedSettingsRejected({ key, reason: result.rejected }, [
        ...result.problems,
      ]));
      if (result.rejected === "newer") writable = false;
      else if (text !== null) storage.set(`${key}.broken`, text);
    }
    return result.document;
  };

  let value = read(storage.get(key));

  const commit = (
    next: Readonly<SettingsDocument>,
    how: { readonly apply: boolean; readonly save: boolean },
  ) => {
    const previous = value;
    if (formatDocument(previous as never) === formatDocument(next as never)) return;
    value = next;
    version += 1;
    if (how.save) dirty = true;
    const correction = how.apply && applier !== null ? applier.applyChanges(previous, next) : null;
    if (correction !== null) correct(correction);
    for (const listener of [...listeners]) listener(value);
  };

  /** Commits a correction made while applying (validated; saved with the next write). */
  const correct = (patch: SettingsPatch) => {
    const checked = checkSettingsDocument(merge(value, patch));
    if ("problems" in checked) return;
    value = checked.document;
    version += 1;
    dirty = true;
  };

  /** Validates and commits a change; TAE9013 (thrown) with every problem. */
  const change = (site: string, next: Record<string, unknown>, touchesInput: boolean) => {
    if (touchesInput) applier?.assertInputChangeAllowed(site);
    const checked = checkSettingsDocument(next);
    if ("problems" in checked) {
      throw engineErrors.invalidSettings({ site }, checked.problems as ValidationProblem[]);
    }
    commit(checked.document, { apply: true, save: true });
  };

  // Another tab wrote the key: re-read and re-apply; nothing is saved for it.
  const unwatch = storage.watch?.(key, (text) => {
    commit(read(text), { apply: true, save: false });
  }) ?? (() => {});

  const flushToStorage = () => {
    applier?.sync();
    if (!dirty || !writable) return;
    dirty = false;
    storage.set(key, formatDocument(value as never));
  };

  const page = globalThis as Partial<PageEvents>;
  const pageHide = storage.persistent && typeof page.addEventListener === "function";
  if (pageHide) page.addEventListener!("pagehide", flushToStorage);

  return {
    key,
    get value() {
      return value;
    },
    get version() {
      return version;
    },
    get persistent() {
      return writable && storage.persistent;
    },
    update(patch) {
      change("settings.update", merge(value, patch), patch.input !== undefined);
    },
    reset(section = "all") {
      const next: Record<string, unknown> = section === "all"
        ? { ...DEFAULT_SETTINGS }
        : { ...value, [section]: DEFAULT_SETTINGS[section] };
      change(`settings.reset("${section}")`, next, section === "input" || section === "all");
    },
    setGame(gameKey, text) {
      const game: Record<string, string> = { ...value.game };
      if (text === null) delete game[gameKey];
      else game[gameKey] = text;
      change(`settings.setGame("${gameKey}")`, { ...value, game }, false);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    attach(game) {
      if (applier !== null && sameTarget(applier.target, game)) return;
      applier?.dispose();
      applier = createSettingsApplier(game, {
        value: () => value,
        writeBack(patch) {
          const checked = checkSettingsDocument(merge(value, patch));
          if ("problems" in checked) {
            log.warn(
              engineErrors.invalidSettings({ site: "settings write-back" }, checked.problems),
            );
            return;
          }
          commit(checked.document, { apply: false, save: true });
        },
      });
      const correction = applier.applyAll(value);
      if (correction !== null) {
        correct(correction);
        for (const listener of [...listeners]) listener(value);
      }
    },
    flushToStorage,
    settled: () => applier?.settled() ?? Promise.resolve(),
    adopt(text) {
      const read = readAccountSettings(text, value);
      if ("reason" in read) {
        log.warn(netErrors.accountSettingsRejected({ reason: read.reason }, [...read.problems]));
        return false;
      }
      commit(read.document, { apply: true, save: true });
      return true;
    },
    dispose() {
      applier?.dispose();
      applier = null;
      unwatch();
      if (pageHide) page.removeEventListener?.("pagehide", flushToStorage);
    },
  };
}
