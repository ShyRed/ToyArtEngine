/**
 * Focus handling of the Screen Stack for one runtime (M05 contract §11.2 steps 4–5, §11.4,
 * §11.5): focus groups wired to the focus ring and TAE9407, focusing a Screen's group item when
 * focus may move ("inside this Game"), restoring focus on pop, the recovery check of each flush,
 * and the pointer-lock exit of a modal push. Since M22 (§13.4) the first focus of a Screen and the
 * fallback on pop go to its default control (`default_focus.ts`), and a Screen without a
 * focusable control focuses its root.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import type { UiOverlay } from "../overlay/overlay.ts";
import { uiErrors } from "../ui_errors.ts";
import { defaultFocusTarget, focusableRoot, groupOf } from "./default_focus.ts";
import { type FocusGroupOptions, ScreenFocusGroup } from "./focus_group.ts";
import type { ScreenEntry } from "./screen_entry.ts";
import {
  FocusRing,
  gameContainer,
  isInert,
  mayTakeFocus,
  needsFocusRecovery,
} from "./screen_focus.ts";

/** What the keeper reads from the runtime. */
export interface ScreenFocusDeps {
  readonly document: UiDocument | null;
  readonly overlay: UiOverlay;
}

/** Focus of the Screens of one runtime. */
export class ScreenFocusKeeper {
  /** The one element that carries `.toy-focus-ring`. */
  readonly ring = new FocusRing();
  readonly #deps: ScreenFocusDeps;
  readonly #ringForCalls: () => boolean;

  /** `ringForCalls`: whether focus moves show the ring now (false after pointer input). */
  constructor(deps: ScreenFocusDeps, ringForCalls: () => boolean) {
    this.#deps = deps;
    this.#ringForCalls = ringForCalls;
  }

  /** A focus group of `entry` (declared by host.focusGroup or implicit). */
  createGroup(
    entry: ScreenEntry,
    element: UiElement,
    options: FocusGroupOptions,
  ): ScreenFocusGroup {
    const orientation = options.orientation ?? "vertical";
    const group = new ScreenFocusGroup(element, options, {
      wrap: () => options.wrap ?? (entry.groups.length === 1 && orientation !== "grid"),
      focus: (item, withRing) => this.ring.focus(item, withRing),
      ringForCalls: this.#ringForCalls,
      empty: () => getLogger("ui").warn(uiErrors.emptyFocusGroup({ screen: entry.name })),
      selected: (selected) => (entry.lastGroup = selected),
      removed: (removed) => {
        const index = entry.groups.indexOf(removed);
        if (index >= 0) entry.groups.splice(index, 1);
        if (entry.lastGroup === removed) entry.lastGroup = null;
      },
    });
    entry.groups.push(group);
    return group;
  }

  /**
   * Focuses a group item of a modal entry (`index`, else the group's own) when focus may move
   * (`force` skips the "inside this Game" check); otherwise only selects it (roving tabindex).
   * `blocked` (the loading screen) never moves focus.
   */
  focusEntry(entry: ScreenEntry, index: number | null, force: boolean, blocked: boolean): void {
    const document = this.#deps.document;
    const box = this.#container();
    if (document === null || box === null || !entry.modal || entry.root === null) return;
    const last = entry.lastGroup;
    const may = !blocked && (force || mayTakeFocus(document, box, document.activeElement));
    if (index === null && (last === null || last.items.length === 0)) {
      this.#focusDefault(entry, may);
      return;
    }
    const group = last !== null && last.items.length > 0
      ? last
      : entry.groups.find((candidate) => candidate.items.length > 0);
    if (group === undefined) return;
    if (may) {
      group.focusAt(index ?? group.index, this.#ringForCalls());
      entry.lastGroup = group;
    } else {
      group.select(index ?? group.index);
    }
  }

  /**
   * Focus after `closing` left the top: the remembered element when still connected and not
   * inert, else the new top's first item; nothing when focus is outside this Game.
   */
  restore(closing: ScreenEntry, top: ScreenEntry | null, blocked: boolean): void {
    const document = this.#deps.document;
    const box = this.#container();
    if (document === null || box === null) return;
    if (!mayTakeFocus(document, box, document.activeElement)) return;
    const remembered = closing.remembered as UiElement | null;
    if (
      remembered !== null && remembered !== document.body && remembered.isConnected &&
      !isInert(remembered) && typeof remembered.focus === "function"
    ) {
      this.ring.focus(remembered, this.#ringForCalls());
      return;
    }
    if (top !== null) {
      top.lastGroup = null; // its last control is gone: the default control (§13.4)
      this.focusEntry(top, null, true, blocked);
    } else if (closing.root?.contains(document.activeElement) === true) {
      (document.activeElement as UiElement).blur?.();
    }
  }

  /**
   * Focuses (`may`) or only selects the default control of `entry` (M22 §13.4); the root when the
   * Screen has no focusable control.
   */
  #focusDefault(entry: ScreenEntry, may: boolean): void {
    const root = entry.root!;
    const target = defaultFocusTarget(root, entry.definition.defaultFocus, entry.groups);
    const found = target === null ? null : groupOf(entry.groups, target);
    if (found !== null) {
      entry.lastGroup = found.group;
      if (may) found.group.focusAt(found.index, this.#ringForCalls());
      else found.group.select(found.index);
      return;
    }
    if (!may) return;
    this.ring.focus(target ?? focusableRoot(root), this.#ringForCalls());
  }

  /** Read pass: true when the top modal Screen must get focus back (§11.5 recovery). */
  needsRecovery(top: ScreenEntry | null): boolean {
    const document = this.#deps.document;
    const box = this.#container();
    if (top === null || !top.modal || top.root === null || document === null || box === null) {
      return false;
    }
    // M08 §19: focus inside the in-game editor stays there (the editor sits above Game Screens).
    const editor = this.#deps.overlay.layer("editor");
    const active = document.activeElement;
    if (editor !== null && active !== null && editor.contains(active as never)) return false;
    const dev = this.#deps.overlay.layer("dev");
    return needsFocusRecovery(document, box, top.root, dev, document.activeElement);
  }

  /** Exits pointer lock when this Game's container holds it (another split-view pane keeps its lock). */
  exitPointerLock(): void {
    const document = this.#deps.document;
    const box = this.#container();
    const locked = document?.pointerLockElement ?? null;
    if (locked !== null && box !== null && box.contains(locked)) document!.exitPointerLock?.();
  }

  #container() {
    const root = this.#deps.overlay.root;
    const document = this.#deps.document;
    return root === null || document === null ? null : gameContainer(root, document);
  }
}
