/**
 * One Screen on the stack (M05 contract §11.1–§11.3): its definition with the defaults applied,
 * its Binding Context and Tick Hold releases, its root and backdrop, its focus groups, and the
 * `host.ui` that disposes the Bound Values, localizations, anchors and mounts made through it when
 * the Screen closes.
 *
 * @module
 */

import type { LocalPlayerSlot } from "@toyart/input";
import type { UiElement } from "../dom/ui_dom.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { ScreenDefinition, ScreenView } from "./define_screen.ts";
import type { ScreenFocusGroup } from "./focus_group.ts";
import type { PlayerContextHold } from "./player_context_hold.ts";

/** Where a Screen's root is in its life. */
export type ScreenState = "queued" | "entering" | "active" | "leaving" | "closed";

/** One Screen of the stack. */
export interface ScreenEntry {
  readonly definition: ScreenDefinition<unknown>;
  readonly props: unknown;
  readonly name: string;
  readonly modal: boolean;
  readonly dismissible: boolean;
  /**
   * The Menu Owner: the Local Player whose Input navigates this Screen (M20 §5); slot 0 after the
   * owner left while the Screen was open.
   */
  readonly player: LocalPlayerSlot;
  /** The Binding Context name navigation checks ("menu" for a Screen with context null). */
  readonly navigationContext: string;
  /** The Screen's context on the owner's Input and `blocked` on the other Players' Inputs. */
  readonly contexts: PlayerContextHold;
  /** Releases {@link contexts} (idempotent). */
  readonly releaseContext: () => void;
  readonly releaseHold: () => void;
  readonly resolve: (result: unknown) => void;
  state: ScreenState;
  root: UiElement | null;
  backdrop: UiElement | null;
  view: ScreenView | void;
  readonly groups: ScreenFocusGroup[];
  /** The group navigation last focused (recovery re-focuses its clamped index). */
  lastGroup: ScreenFocusGroup | null;
  /** The element focused before the push (restored on pop when still usable). */
  remembered: unknown;
  /** Teardown of everything made through host.ui and of the root's listeners. */
  readonly disposers: (() => void)[];
  /** The result handed to `closed`. */
  result: unknown;
  /** Seconds of real time spent leaving (removal after LEAVE_FALLBACK_S at the latest). */
  leavingFor: number;
  /** `animationend` fired on the leaving root. */
  animationEnded: boolean;
}

/** What a new entry is made of (push has taken the context and hold already). */
export interface ScreenEntryInit {
  readonly definition: ScreenDefinition<unknown>;
  readonly props: unknown;
  /** The pushed Binding Context, or null. */
  readonly context: string | null;
  /** The Menu Owner. */
  readonly player: LocalPlayerSlot;
  /** The context pushes push has made already. */
  readonly contexts: PlayerContextHold;
  readonly releaseHold: () => void;
  /** The focus to restore on pop (a replacing Screen inherits the replaced one's). */
  readonly remembered: unknown;
}

/** A queued entry with the definition's defaults applied, and its `closed` promise. */
export function createScreenEntry(
  init: ScreenEntryInit,
): { readonly entry: ScreenEntry; readonly closed: Promise<unknown> } {
  let resolve!: (result: unknown) => void;
  const closed = new Promise<unknown>((done) => (resolve = done));
  const definition = init.definition;
  const entry: ScreenEntry = {
    definition,
    props: init.props,
    name: definition.name,
    modal: definition.modal !== false,
    dismissible: definition.dismissible !== false,
    get player() {
      return init.contexts.owner;
    },
    navigationContext: init.context ?? "menu",
    contexts: init.contexts,
    releaseContext: () => init.contexts.release(),
    releaseHold: init.releaseHold,
    resolve,
    state: "queued",
    root: null,
    backdrop: null,
    view: undefined,
    groups: [],
    lastGroup: null,
    remembered: init.remembered,
    disposers: [],
    result: undefined,
    leavingFor: 0,
    animationEnded: false,
  };
  return { entry, closed };
}

/** Methods of UiRuntime whose results host.ui disposes with the Screen. */
const TRACKED: ReadonlySet<PropertyKey> = new Set([
  "bind",
  "text",
  "attribute",
  "toggleClass",
  "styleVariable",
  "hidden",
  "message",
  "localize",
  "anchor",
  "mount",
]);

/** Turns a tracked method's result into its teardown. */
function teardownOf(result: unknown): (() => void) | null {
  if (typeof result === "function") return result as () => void;
  if (typeof result === "object" && result !== null && "dispose" in result) {
    const disposable = result as { dispose(): void };
    return () => disposable.dispose();
  }
  return null;
}

/**
 * A view of `ui` whose Bound Values, localizations, anchors and mounts are recorded in `disposers`
 * (every other member is the runtime's own).
 */
export function trackingUi(ui: UiRuntime, disposers: (() => void)[]): UiRuntime {
  return new Proxy(ui, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (!TRACKED.has(property)) return value.bind(target);
      return (...args: unknown[]) => {
        const result = value.apply(target, args);
        const teardown = teardownOf(result);
        if (teardown !== null) disposers.push(teardown);
        return result;
      };
    },
  });
}

/** Runs every teardown once (newest first) and empties the list. */
export function runDisposers(disposers: (() => void)[]): void {
  while (disposers.length > 0) {
    const dispose = disposers.pop()!;
    dispose();
  }
}
