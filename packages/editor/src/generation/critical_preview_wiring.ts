/**
 * One live-preview follower per editor session (M12 §14): created when the Generation section is
 * first shown, then fed by a signal effect on the working Level settings and the base document, so
 * Undo, Redo and Revert reach it even while the panel is closed. It lives as long as the session.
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

const followers = new WeakMap<object, CriticalPreviewFollower>();

/** The working settings signal of the session, when it tracks them (the real session does). */
function levelSettingsSignal(context: ContentContext): ReadonlySignal<LevelSettings> | undefined {
  return (context.session as { readonly levelSettings?: ReadonlySignal<LevelSettings> })
    .levelSettings;
}

/** The session's follower, created (and subscribed) on the first call. */
export function previewFollowerOf(context: ContentContext): CriticalPreviewFollower {
  const known = followers.get(context.session);
  if (known !== undefined) return known;
  const host = context.host;
  const seam = host.criticalPreview;
  const follower = createCriticalPreviewFollower({
    preview: seam === undefined ? undefined : (setting) => seam(setting),
    library: () => recipeLibraryOf(host.world),
  });
  followers.set(context.session, follower);
  const workingSettings = levelSettingsSignal(context);
  effect(() => {
    const settings = workingSettings?.value ?? contentStateOf(context).settings();
    const working = recipeSettingOf(settings);
    const saved = recipeSettingOf(context.session.base.value?.settings);
    // The engine dresses with the working setting, so cosmetic overrides show at once, locally.
    host.setWorkingLevelRecipe?.(sameRecipeSetting(working, saved) ? undefined : working);
    follower.observe(working, saved);
  });
  return follower;
}
