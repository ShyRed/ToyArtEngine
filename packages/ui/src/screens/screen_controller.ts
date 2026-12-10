/**
 * The state machine behind `ui.screens` (M05 contract §11.2, §11.3): the entries on the stack and
 * the roots still leaving, push (context, hold, queue or attach), close (release, leave
 * transition, focus restore, `onResume`), `inert` on lower layers and Screens, pointer-lock exit,
 * focus on push and recovery in the flush, and removal of leaving roots after `animationend` or
 * 300 ms of real time (at once with reduced motion or on a root without animations: fake roots).
 * Each entry has a Menu Owner (M20 §5) whose Input gets the context; a blocking context also
 * blocks the other Local Players (`PlayerContextHold`).
 *
 * @module
 */

import type { LocalPlayerSlot } from "@toyart/input";
import type { UiElement } from "../dom/ui_dom.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { emitUiSound } from "../ui_sounds.ts";
import { defineScreen, type ScreenDefinition } from "./define_screen.ts";
import { contextBelow, PlayerContextHold } from "./player_context_hold.ts";
import { createScreenEntry, type ScreenEntry } from "./screen_entry.ts";
import { containTab } from "./screen_focus.ts";
import { ScreenFocusKeeper } from "./screen_focus_keeper.ts";
import { buildScreenRoot, removeScreenRoot } from "./screen_root.ts";
import { ensureFocusRingCss } from "./focus_ring_css.ts";

/** Seconds of real time after which a leaving root is removed without `animationend` (TUNED). */
export const LEAVE_FALLBACK_S = 0.3;

/** How closing a Screen treats focus and the Screen below. */
export interface CloseOptions {
  readonly restoreFocus: boolean;
  readonly resume: boolean;
}

/** Closing the top Screen: restore focus, call the new top's onResume. */
export const CLOSE_TOP: CloseOptions = { restoreFocus: true, resume: true };
/** Closing a Screen that another one replaces (no focus restore, no onResume). */
export const CLOSE_QUIET: CloseOptions = { restoreFocus: false, resume: false };

/** Sets `inert` only when it changes. */
function setInert(element: UiElement | null, on: boolean): void {
  if (element !== null && element.inert !== on) element.inert = on;
}

/** The Screen Stack's state of one runtime. */
export class ScreenController {
  readonly entries: ScreenEntry[] = [];
  readonly names: string[] = [];
  version = 0;
  /** The loading screen's element while it blocks menus. */
  loadingElement: UiElement | null = null;
  readonly #deps: UiPartDeps;
  readonly #leaving: ScreenEntry[] = [];
  readonly #focus: ScreenFocusKeeper;
  readonly #onChange: () => void;
  #idCount = 0;
  #recover = false;

  /** `ringForCalls`: whether focus moves show the ring now; `onChange`: after every stack change. */
  constructor(deps: UiPartDeps, ringForCalls: () => boolean, onChange: () => void) {
    this.#deps = deps;
    this.#focus = new ScreenFocusKeeper(deps, ringForCalls);
    this.#onChange = onChange;
  }

  /** The focus ring of this runtime's Screens. */
  get ring() {
    return this.#focus.ring;
  }

  /** The top entry, or null. */
  get top(): ScreenEntry | null {
    return this.entries.at(-1) ?? null;
  }

  /** True when an openOn trigger may open a Screen (empty stack or non-modal top). */
  get canOpen(): boolean {
    const top = this.top;
    return top === null || !top.modal;
  }

  /** TAE9408 inside Tick phases. */
  guard(operation: string): void {
    const phase = this.#deps.world.phase;
    if (phase === "preTick" || phase === "tick" || phase === "postTick") {
      throw uiErrors.screenChangeInsideTick({ operation, phase });
    }
  }

  /** A per-runtime unique id. */
  nextId(prefix: string): string {
    this.#idCount += 1;
    return `${prefix}-${this.#idCount}`;
  }

  /** The Menu Owner of the top Screen, else slot 0 (the default owner of a push, M20 §5). */
  get owner(): LocalPlayerSlot {
    return this.top?.player ?? 0;
  }

  /**
   * Steps 1–5 of push (no phase guard: callers guard). `player` is the Menu Owner: the context
   * goes on that Player's Input and, for a blocking context, `blocked` on every other Player's.
   */
  push(
    screen: ScreenDefinition<unknown>,
    props: unknown,
    replacing: ScreenEntry | null,
    player: LocalPlayerSlot = this.owner,
  ): {
    readonly entry: ScreenEntry;
    readonly closed: Promise<unknown>;
  } {
    const deps = this.#deps;
    const definition = defineScreen(screen);
    const context = definition.context === undefined ? "menu" : definition.context;
    const reason = `ui.screen:${definition.name}`;
    const ownerContexts = deps.input.inputOf(player).contexts;
    const blockOthers = context !== null && contextBelow(ownerContexts, context) === "block";
    const contexts = new PlayerContextHold(deps.input, player, context, reason, blockOthers);
    const releaseHold = definition.holdTicks === true
      ? deps.world.resource("time").hold(reason)
      : () => {};
    const { entry, closed } = createScreenEntry({
      definition,
      props,
      context,
      player,
      contexts,
      releaseHold,
      remembered: replacing?.remembered ?? null,
    });
    this.entries.push(entry);
    this.#changed();
    if (entry.modal) emitUiSound(deps.ui, "open");
    if (deps.overlay.attached) this.attach(entry, true);
    return { entry, closed };
  }

  /** Closes `entry` wherever it is on the stack (no-op when already closing). */
  close(entry: ScreenEntry, result: unknown, options: CloseOptions = CLOSE_TOP): void {
    this.guard("ScreenHandle.close()");
    if (entry.state === "closed" || entry.state === "leaving") return;
    const wasTop = this.top === entry;
    const index = this.entries.indexOf(entry);
    if (index >= 0) this.entries.splice(index, 1);
    entry.result = result;
    entry.releaseContext();
    entry.releaseHold();
    this.#changed();
    if (entry.root === null) {
      this.#finish(entry);
    } else {
      entry.state = "leaving";
      entry.leavingFor = 0;
      entry.animationEnded = false;
      entry.root.setAttribute("data-toy-state", "leaving");
      entry.backdrop?.remove();
      entry.backdrop = null;
      this.#leaving.push(entry);
    }
    this.applyInert();
    if (wasTop && entry.modal && options.restoreFocus) emitUiSound(this.#deps.ui, "close");
    if (!wasTop) return;
    if (options.restoreFocus) this.#focus.restore(entry, this.top, this.loadingElement !== null);
    if (options.resume) this.top?.view?.onResume?.();
  }

  /** Steps 3–5 of push for an entry without a root (`focus`: take focus when allowed). */
  attach(entry: ScreenEntry, focus: boolean): void {
    const deps = this.#deps;
    const document = deps.document;
    const slot = deps.overlay.slot(entry.definition.slot ?? "modal");
    if (document === null || slot === null || entry.root !== null) return;
    if (entry.remembered === null) entry.remembered = document.activeElement;
    const overlayRoot = deps.overlay.root;
    if (overlayRoot !== null) ensureFocusRingCss(overlayRoot, document); // M22 §13.4
    const loading = this.loadingElement;
    const built = buildScreenRoot(entry, {
      document,
      world: deps.world,
      ui: deps.ui,
      slot,
      before: loading !== null && loading.parentElement === slot ? loading : null,
      close: (owner, result) => this.close(owner, result),
      createGroup: (owner, container, options) =>
        this.#focus.createGroup(owner, container, options),
      keydown: (owner, event) => {
        if (owner.modal && this.top === owner && owner.root !== null) {
          containTab(owner.root, document, event);
        }
      },
      nextId: (prefix) => this.nextId(prefix),
    });
    if (!built) {
      this.#failMount(entry);
      return;
    }
    if (entry.modal) this.#focus.exitPointerLock();
    this.applyInert();
    if (focus) this.focusTop(entry, null, false);
  }

  /** inert on lower Screens, leaving roots, and (under a modal Screen) the world, hud, touch layers. */
  applyInert(): void {
    const overlay = this.#deps.overlay;
    if (!overlay.attached) return;
    const entries = this.entries;
    let anyModal = false;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.root === null) continue;
      anyModal ||= entry.modal;
      setInert(entry.root, this.loadingElement !== null || i < entries.length - 1);
    }
    for (const entry of this.#leaving) setInert(entry.root, true);
    setInert(overlay.layer("world"), anyModal);
    setInert(overlay.layer("hud"), anyModal);
    setInert(overlay.layer("touch"), anyModal);
  }

  /** Focuses a group item of a modal entry (`index`, else the group's own) when focus may move. */
  focusTop(entry: ScreenEntry, index: number | null, force: boolean): void {
    this.#focus.focusEntry(entry, index, force, this.loadingElement !== null);
  }

  /** Blocks Players who joined since the last call under every blocking Screen (M20 §5). */
  syncPlayerContexts(): void {
    const entries = this.entries;
    for (let i = 0; i < entries.length; i++) entries[i].contexts.sync();
  }

  /** Invalidates every focus group's item cache (once per flush and before navigation). */
  invalidateGroups(): void {
    const entries = this.entries;
    for (let i = 0; i < entries.length; i++) {
      const groups = entries[i].groups;
      for (let j = 0; j < groups.length; j++) groups[j].invalidate();
    }
  }

  /** Evaluate pass: leave timers. */
  evaluate(frame: { readonly realDelta: number }): void {
    const leaving = this.#leaving;
    for (let i = 0; i < leaving.length; i++) leaving[i].leavingFor += frame.realDelta;
    this.invalidateGroups();
  }

  /** Read pass: does the top modal Screen need its focus back? */
  read(): void {
    this.#recover = this.loadingElement === null && this.#focus.needsRecovery(this.top);
  }

  /** Write pass: entering → active, removal of finished leaving roots, focus recovery. */
  write(): void {
    const entries = this.entries;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.state !== "entering" || entry.root === null) continue;
      entry.state = "active";
      entry.root.setAttribute("data-toy-state", "active");
    }
    const leaving = this.#leaving;
    const reduceMotion = this.#deps.overlay.reduceMotion;
    for (let i = leaving.length - 1; i >= 0; i--) {
      const entry = leaving[i];
      const root = entry.root;
      const animated = root !== null && "getAnimations" in root && !reduceMotion;
      if (!animated || entry.animationEnded || entry.leavingFor + 1e-9 >= LEAVE_FALLBACK_S) {
        leaving.splice(i, 1);
        this.#finish(entry);
      }
    }
    if (this.#recover) {
      this.#recover = false;
      const top = this.top;
      if (top !== null) this.focusTop(top, null, true);
    }
  }

  /** The Overlay goes away: finish leaving roots, tear down every root (entries stay queued). */
  detach(): void {
    for (const entry of this.#leaving.splice(0)) this.#finish(entry);
    for (const entry of this.entries) {
      removeScreenRoot(entry);
      entry.state = "queued";
    }
  }

  /** Teardown: every Screen closed, contexts and holds released, `closed` resolved. */
  dispose(): void {
    for (const entry of this.#leaving.splice(0)) this.#finish(entry);
    for (const entry of this.entries.splice(0).reverse()) {
      entry.state = "closed";
      removeScreenRoot(entry);
      entry.releaseContext();
      entry.releaseHold();
      entry.resolve(undefined);
    }
    this.#changed();
  }

  #changed(): void {
    this.names.length = 0;
    for (const entry of this.entries) this.names.push(entry.name);
    this.version += 1;
    this.#onChange();
  }

  #failMount(entry: ScreenEntry): void {
    const index = this.entries.indexOf(entry);
    if (index >= 0) this.entries.splice(index, 1);
    entry.state = "closed";
    entry.releaseContext();
    entry.releaseHold();
    this.#changed();
    this.applyInert();
    entry.resolve(undefined);
  }

  /** The root is gone: tear it down and resolve `closed`. */
  #finish(entry: ScreenEntry): void {
    entry.state = "closed";
    removeScreenRoot(entry);
    entry.resolve(entry.result);
  }
}
