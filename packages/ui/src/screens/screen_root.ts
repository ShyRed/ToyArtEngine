/**
 * Building and removing a Screen's root (M05 contract §11.2 step 3, §11.3): the `<section
 * class="toy-screen">` with its role, accessible name, transition state and backdrop, the call of
 * the definition's `mount` (TAE9406 on a throw), the title id, localization and the implicit focus
 * group.
 *
 * @module
 */

import { getLogger, type World } from "@toyart/core";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { FocusGroupOptions, ScreenFocusGroup } from "./focus_group.ts";
import { runDisposers, type ScreenEntry, trackingUi } from "./screen_entry.ts";

/** What building a root needs from the Screens part. */
export interface ScreenRootContext {
  readonly document: UiDocument;
  readonly world: World;
  readonly ui: UiRuntime;
  /** The slot element for the entry. */
  readonly slot: UiElement;
  /** The loading screen's element when visible (roots go before it), else null. */
  readonly before: UiElement | null;
  close(entry: ScreenEntry, result: unknown): void;
  createGroup(
    entry: ScreenEntry,
    container: UiElement,
    options: FocusGroupOptions,
  ): ScreenFocusGroup;
  /** Keydown on the root (Tab containment). */
  keydown(entry: ScreenEntry, event: KeyboardEvent): void;
  nextId(prefix: string): string;
}

/** The thrown value as text. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Builds the entry's root (and backdrop when modal) into the slot and runs its mount. Returns
 * false when the mount threw: TAE9406 is logged, the root removed again (the caller releases the
 * context and hold and resolves `closed` with undefined).
 */
export function buildScreenRoot(entry: ScreenEntry, context: ScreenRootContext): boolean {
  const { document, slot } = context;
  const root = document.createElement("section");
  root.setAttribute("class", entry.modal ? "toy-screen toy-panel" : "toy-screen");
  root.setAttribute("data-toy-screen", entry.name);
  root.setAttribute("data-toy-state", "entering");
  if (entry.modal) {
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
  } else {
    root.setAttribute("role", "region");
  }
  const labelKey = entry.definition.labelKey;
  if (labelKey !== undefined) root.setAttribute("data-toy-label", labelKey);
  if (entry.modal) {
    const backdrop = document.createElement("div");
    backdrop.setAttribute("class", "toy-backdrop");
    backdrop.setAttribute("aria-hidden", "true");
    slot.insertBefore(backdrop, context.before);
    entry.backdrop = backdrop;
  }
  slot.insertBefore(root, context.before);
  entry.root = root;
  entry.state = "entering";
  const onKeydown = (event: Event) => context.keydown(entry, event as KeyboardEvent);
  const onAnimationEnd = (event: Event) => {
    // Only the leave animation counts: the enter animation ends on the same root.
    if ((event.target as unknown) === root && entry.state === "leaving") {
      entry.animationEnded = true;
    }
  };
  root.addEventListener("keydown", onKeydown);
  root.addEventListener("animationend", onAnimationEnd);
  entry.disposers.push(() => {
    root.removeEventListener("keydown", onKeydown);
    root.removeEventListener("animationend", onAnimationEnd);
  });
  try {
    entry.view = entry.definition.mount({
      element: root,
      props: entry.props,
      player: entry.player,
      ui: trackingUi(context.ui, entry.disposers),
      world: context.world,
      close: (result?: unknown) => context.close(entry, result),
      focusGroup: (container, options) => context.createGroup(entry, container, options ?? {}),
    });
  } catch (error) {
    const details = { screen: entry.name, message: messageOf(error), cause: error };
    getLogger("ui").error(uiErrors.screenMountFailed(details));
    removeScreenRoot(entry);
    return false;
  }
  const title = root.querySelector("[data-toy-screen-title]");
  if (title !== null) {
    if (title.id === "") title.id = context.nextId("toy-screen-title");
    root.setAttribute("aria-labelledby", title.id);
  }
  entry.disposers.push(context.ui.localize(root));
  if (entry.modal && entry.groups.length === 0) context.createGroup(entry, root, {});
  for (const group of entry.groups) group.checkEmpty();
  return true;
}

/** Removes the root and backdrop and tears down the view, the host.ui disposers and the groups. */
export function removeScreenRoot(entry: ScreenEntry): void {
  try {
    entry.view?.dispose?.();
  } finally {
    entry.view = undefined;
    runDisposers(entry.disposers);
    for (const group of entry.groups) group.dispose();
    entry.groups.length = 0;
    entry.lastGroup = null;
    entry.backdrop?.remove();
    entry.backdrop = null;
    entry.root?.remove();
    entry.root = null;
  }
}
