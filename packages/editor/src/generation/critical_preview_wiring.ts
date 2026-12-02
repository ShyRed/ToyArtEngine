/**
 * One live-preview follower per editor session (M12 §14): created when the Generation section is
 * first shown, then fed by a signal effect on the working Level settings and the base document, so
 * Undo, Redo and Revert reach it even while the panel is closed. It lives as long as the session:
 * {@link disposePreviewFollower} (the session's `dispose`) ends a running preview and the effect.
 *
 * @module
 */

import { effect, type ReadonlySignal } from "@preact/signals";
import type { LevelSettings } from "@toyart/world";
import { recipeLibraryOf } from "../recipes/recipe_list.tsx";
import { contentStateOf } from "../save/content_state.ts";
import type { ContentContext } from "../save/seams.ts";
import { createCriticalPreviewFollower, type CriticalPreviewFollower } from "./critical_preview.ts";
import { recipeSettingOf, sameRecipeSetting } from "./level_recipe_setting.ts";

interface SessionFollower {
  readonly follower: CriticalPreviewFollower;
  readonly stop: () => void;
}

const followers = new WeakMap<object, SessionFollower>();

/** The working settings signal of the session, when it tracks them (the real session does). */
function levelSettingsSignal(context: ContentContext): ReadonlySignal<LevelSettings> | undefined {
  return (context.session as { readonly levelSettings?: ReadonlySignal<LevelSettings> })
    .levelSettings;
}

/** The session's follower, created (and subscribed) on the first call. */
export function previewFollowerOf(context: ContentContext): CriticalPreviewFollower {
  const known = followers.get(context.session);
  if (known !== undefined) return known.follower;
  const host = context.host;
  const seam = host.criticalPreview;
  const follower = createCriticalPreviewFollower({
    preview: seam === undefined ? undefined : (setting) => seam(setting),
    library: () => recipeLibraryOf(host.world),
  });
  const workingSettings = levelSettingsSignal(context);
  const stop = effect(() => {
    const settings = workingSettings?.value ?? contentStateOf(context).settings();
    const working = recipeSettingOf(settings);
    const base = context.session.base.value;
    const saved = recipeSettingOf(base?.settings);
    const levelId = base?.id ?? null;
    // The engine dresses with the working setting, so cosmetic overrides show at once, locally;
    // it applies only while the Edit State's Level is the World's.
    const setting = sameRecipeSetting(working, saved) ? undefined : working;
    if (levelId === null) host.setWorkingLevelRecipe?.(setting);
    else host.setWorkingLevelRecipe?.(setting, levelId);
    follower.observe(working, saved, levelId);
  });
  followers.set(context.session, { follower, stop });
  return follower;
}

/**
 * Ends the session's follower (the editor session's `dispose`): a running preview gets
 * `criticalPreview(null)`, the effect stops and the engine's working setting is cleared.
 */
export function disposePreviewFollower(context: ContentContext): void {
  const known = followers.get(context.session);
  if (known === undefined) return;
  followers.delete(context.session);
  known.stop();
  known.follower.dispose();
  context.host.setWorkingLevelRecipe?.(undefined);
}
