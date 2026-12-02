/**
 * The live preview of the Level Recipe (M12 §14, ADR 0084): follows the working Level settings and
 * calls the Editor Host seam `criticalPreview(setting)` whenever the Recipe, the seed or a critical
 * override changes, throttled ({@link createThrottle}).
 *
 * - A change of only cosmetic overrides sends nothing: the engine applies those locally.
 * - Back to the document's setting (Revert, or Undo to it) while a preview runs: `criticalPreview(null)`.
 * - A Save that makes the document's setting equal the working one ends the preview without a
 *   call: the saved revision ends it on the server.
 * - Another Level opened (its document id differs) or the follower disposed while a preview runs:
 *   `criticalPreview(null)` at once, because neither changes the previewed Level's revision, so
 *   the server would keep serving the preview to every Room member.
 *
 * Every change source goes through {@link CriticalPreviewFollower.observe}, so panel edits, Undo,
 * Redo and Revert behave alike.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";
import type { RecipeLibrary } from "@toyart/procgen";
import { overrideSide } from "./generation_rows.ts";
import {
  canonicalRecipeSetting,
  type CriticalPreviewResult,
  type LevelRecipeSetting,
} from "./level_recipe_setting.ts";
import { createThrottle, type ThrottleTimers } from "./preview_throttle.ts";

/** The Editor Host seam (M12 §14), wired by the engine to `game.critical.preview`. */
export type CriticalPreviewSeam = (
  setting: LevelRecipeSetting | null,
) => Promise<CriticalPreviewResult>;

/** What the section shows about the preview. */
export type CriticalPreviewStatus =
  | { readonly state: "idle" }
  | { readonly state: "pending" }
  | { readonly state: "ok"; readonly revision: number }
  | { readonly state: "failed"; readonly code: string; readonly message: string };

/** What a follower needs. */
export interface CriticalPreviewFollowerOptions {
  /** The host seam; undefined when the host has none (no preview, nothing sent). */
  readonly preview: CriticalPreviewSeam | undefined;
  /** The World's Recipe library, or null (then every override counts as critical). */
  readonly library: () => RecipeLibrary | null;
  /** Timers of the throttle (tests). */
  readonly timers?: ThrottleTimers;
}

/** Follows the working and the document's setting and drives the preview. */
export interface CriticalPreviewFollower {
  /**
   * Called with the current working and document setting after every change, and the id of the
   * Edit State's document (undefined: not tracked).
   */
  observe(
    working: LevelRecipeSetting | null,
    saved: LevelRecipeSetting | null,
    levelId?: string | null,
  ): void;
  /** True while a preview other than the document's setting is shown. */
  readonly active: boolean;
  readonly status: Signal<CriticalPreviewStatus>;
  /** Drops a pending call and ends a running preview (`criticalPreview(null)`). */
  dispose(): void;
}

/** The part of a setting the server regenerates for: name, seed and non-cosmetic overrides. */
export function criticalKey(
  setting: LevelRecipeSetting | null,
  library: RecipeLibrary | null,
): string {
  if (setting === null) return "null";
  const overrides: Record<string, LevelRecipeSetting["overrides"][string]> = {};
  for (const [key, value] of Object.entries(setting.overrides)) {
    const side = library === null ? undefined : overrideSide(library, setting.name, key);
    if (side !== "cosmetic") overrides[key] = value;
  }
  return canonicalRecipeSetting({ ...setting, overrides });
}

/** Creates a follower; nothing is sent until the first change after the first observation. */
export function createCriticalPreviewFollower(
  options: CriticalPreviewFollowerOptions,
): CriticalPreviewFollower {
  const status = signal<CriticalPreviewStatus>({ state: "idle" });
  let started = false;
  let lastWorking = "";
  let lastSaved = "";
  let lastLevel: string | null | undefined = undefined;
  let active = false;
  const send = (setting: LevelRecipeSetting | null) => {
    const preview = options.preview;
    if (preview === undefined) return;
    status.value = { state: "pending" };
    const failed = (error: unknown) => {
      const code = (error as { readonly code?: unknown })?.code;
      status.value = {
        state: "failed",
        code: typeof code === "string" ? code : "",
        message: error instanceof Error ? error.message : String(error),
      };
    };
    try {
      preview(setting).then((result) => {
        status.value = result.ok
          ? { state: "ok", revision: result.revision }
          : { state: "failed", code: result.code, message: `The preview failed (${result.code}).` };
      }, failed);
    } catch (error) {
      failed(error);
    }
  };
  const throttle = createThrottle(send, options.timers);
  /** Ends a running preview now (no throttle: the trigger is not a stream of edits). */
  const endPreview = () => {
    throttle.dispose();
    if (!active) return;
    active = false;
    send(null);
  };
  return {
    observe(working, saved, levelId) {
      const library = options.library();
      const workingKey = criticalKey(working, library);
      const savedKey = criticalKey(saved, library);
      const levelChanged = started && levelId !== undefined && lastLevel !== undefined &&
        levelId !== lastLevel;
      if (levelId !== undefined) lastLevel = levelId;
      if (!started || levelChanged) {
        // First observation, or another Level opened: its setting is the new base.
        if (levelChanged) endPreview();
        started = true;
        lastWorking = workingKey;
        lastSaved = savedKey;
        return;
      }
      const savedChanged = savedKey !== lastSaved;
      const workingChanged = workingKey !== lastWorking;
      lastSaved = savedKey;
      lastWorking = workingKey;
      if (savedChanged && savedKey === workingKey) {
        // Saved: the server ends the preview with the new revision.
        throttle.dispose();
        active = false;
        return;
      }
      if (!workingChanged || options.preview === undefined) return;
      if (workingKey === savedKey) {
        if (!active) return;
        active = false;
        throttle.push(null);
        return;
      }
      active = true;
      throttle.push(working);
    },
    get active() {
      return active;
    },
    status,
    dispose: endPreview,
  };
}
