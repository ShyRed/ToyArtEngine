/**
 * A fake {@link AudioLifecycleEnvironment} for lifecycle tests: a window and document that record
 * listeners and dispatch events, and a context factory that counts constructions.
 *
 * @module
 */

import type { AudioLifecycleEnvironment } from "../audio_api.ts";
import { type FakeAudioContext, type FakeAudioContextOptions } from "./fake_audio_context.ts";
import { createFakeAudioContext } from "./fake_audio_context.ts";

/** An event target that records listeners and dispatches by type. */
class FakeTarget {
  readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    let set = this.listeners.get(type);
    if (set === undefined) this.listeners.set(type, set = new Set());
    set.add(listener);
  }
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.get(type)?.delete(listener);
  }
  /** Listeners registered for `type`. */
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  dispatch(type: string): void {
    const event = new Event(type);
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      if (typeof listener === "function") listener(event);
      else listener.handleEvent(event);
    }
  }
}

/** The fake environment plus handles to drive it. */
export interface FakeLifecycleEnvironment extends AudioLifecycleEnvironment {
  readonly window: FakeTarget & Pick<Window, "addEventListener" | "removeEventListener">;
  readonly document:
    & FakeTarget
    & Pick<Document, "addEventListener" | "removeEventListener">
    & { visibilityState: DocumentVisibilityState };
  /** Every context the factory created. */
  readonly contexts: FakeAudioContext[];
  /** Dispatches a gesture event (`pointerdown`, `keydown`, `touchend`) on the window. */
  gesture(type?: "pointerdown" | "keydown" | "touchend"): void;
  /** Sets `document.visibilityState` and dispatches `visibilitychange`. */
  setVisibility(state: DocumentVisibilityState): void;
}

/**
 * Creates a fake lifecycle environment. Contexts start "suspended" (as a context made outside a
 * gesture would) and `resume()` runs them unless `contextOptions.resumes` is false.
 */
export function createFakeLifecycleEnvironment(
  contextOptions: FakeAudioContextOptions = {},
): FakeLifecycleEnvironment {
  const window = new FakeTarget();
  const document = Object.assign(new FakeTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  const contexts: FakeAudioContext[] = [];
  return {
    window: window as FakeLifecycleEnvironment["window"],
    document: document as FakeLifecycleEnvironment["document"],
    contexts,
    createContext: () => {
      const context = createFakeAudioContext({ state: "suspended", ...contextOptions });
      contexts.push(context);
      return context.asContext();
    },
    gesture: (type = "pointerdown") => window.dispatch(type),
    setVisibility: (state) => {
      document.visibilityState = state;
      document.dispatch("visibilitychange");
    },
  };
}
