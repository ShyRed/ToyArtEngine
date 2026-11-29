/**
 * @toyart/ui/preact (UI-03, M05 contract §14): the optional Preact binding. A Bound Value's watcher
 * sets a signal (or a state tick) inside the flush's write pass, so Preact re-renders at most once
 * per Frame, and only in Frames where the value changed. Games import it as
 * `@toyart/engine/preact`; nothing in `@toyart/ui`'s or `@toyart/engine`'s static graph imports this
 * module, so a Game that never imports it ships no Preact.
 *
 * Five exports: {@link UiProvider}, {@link useUi}, {@link useBound}, {@link boundSignal},
 * {@link mountPreact}, plus the JSX type of `<toy-glyph>`.
 *
 * @module
 */

import {
  type ComponentChildren,
  createContext,
  h,
  type HTMLAttributes,
  render,
  type VNode,
} from "preact";
import { useContext, useLayoutEffect, useMemo, useState } from "preact/hooks";
import { type ReadonlySignal, signal } from "@preact/signals";
import type {
  BindOptions,
  Bound,
  OverlaySlotName,
  Selector,
  UiElement,
  UiRuntime,
} from "@toyart/ui";
import { uiErrors } from "@toyart/ui";

const UiContext = createContext<UiRuntime | null>(null);

/** Provides the UiRuntime to useUi(). */
export function UiProvider(
  props: { readonly ui: UiRuntime; readonly children?: ComponentChildren },
): VNode {
  return h(UiContext.Provider, { value: props.ui }, props.children) as unknown as VNode;
}

/** The UiRuntime from the nearest UiProvider (throws TAE9409 without one). */
export function useUi(): UiRuntime {
  const ui = useContext(UiContext);
  if (ui === null) throw uiErrors.missingUiProvider({ hook: "useUi()" });
  return ui;
}

/**
 * Binds a selector for the component's lifetime and returns its current value; the component
 * re-renders only in flushes where the value changed. `deps` re-create the Bound when they change.
 */
export function useBound<T>(
  selector: Selector<T>,
  options?: BindOptions<T>,
  deps: readonly unknown[] = [],
): T {
  const ui = useContext(UiContext);
  if (ui === null) throw uiErrors.missingUiProvider({ hook: "useBound()" });
  const [, setTick] = useState(0);
  const bound = useMemo(() => ui.bind(selector, options), [ui, ...deps]);
  const rendered = bound.value;
  useLayoutEffect(() => {
    const stop = bound.watch(() => setTick((tick) => tick + 1));
    // A flush between this render and the subscription changed the value: render it now.
    if (!Object.is(bound.value, rendered)) setTick((tick) => tick + 1);
    return () => {
      stop();
      bound.dispose();
    };
  }, [bound]);
  return rendered;
}

/** A read-only signal mirroring a Bound Value; its value is set in the flush's write pass. Disposing the Bound freezes it. */
export function boundSignal<T>(bound: Bound<T>): ReadonlySignal<T> {
  const mirror = signal(bound.value);
  bound.watch((value) => {
    mirror.value = value;
  });
  return mirror;
}

/** The DOM surface `render` needs from an element target (real elements have it). */
type RenderRoot = Parameters<typeof render>[1];

/**
 * Renders `vnode` wrapped in UiProvider. With an Overlay Slot name: into a fresh `div` mounted in
 * that slot (`ui.mount`, queued before attach). With an element: directly into it (a Screen's
 * `host.element`, editor chrome outside the Game container); the element's existing children are
 * replaced. Returns an idempotent unmount that unrenders (and removes the fresh `div`).
 */
export function mountPreact(
  ui: UiRuntime,
  target: OverlaySlotName | UiElement,
  vnode: VNode,
): () => void {
  let container: UiElement;
  let unmountSlot = () => {};
  if (typeof target === "string") {
    if (ui.document === null) throw uiErrors.uiNeedsDocument({ site: "mountPreact" });
    container = ui.document.createElement("div");
    unmountSlot = ui.mount(target, container);
  } else {
    container = target;
    container.replaceChildren(); // Preact would otherwise try to reuse foreign children
  }
  const root = container as unknown as RenderRoot;
  render(h(UiProvider, { ui }, vnode), root);
  let mounted = true;
  return () => {
    if (!mounted) return;
    mounted = false;
    render(null, root);
    unmountSlot();
  };
}

// JSX type of the Glyph element, so `<toy-glyph action="jump" label="none" />` type-checks in .tsx
// (Preact 11's IntrinsicElements has no index signature).
declare module "preact" {
  namespace JSX {
    interface IntrinsicElements {
      "toy-glyph": HTMLAttributes<HTMLElement> & {
        action?: string;
        control?: string;
        device?: "keyboardMouse" | "gamepad" | "touch";
        label?: "full" | "control" | "none";
      };
    }
  }
}
