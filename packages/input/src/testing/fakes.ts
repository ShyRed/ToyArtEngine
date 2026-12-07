/**
 * Test doubles for the device adapters: a fake EventTarget, a fake canvas, fake gamepads, a tiny
 * fake DOM for the Overlay, and an InputRuntime driven by a fake phase. Used by `*_test.ts` only.
 *
 * @module
 */

import type { Phase } from "@toyart/core";
import type { InputOptions } from "../default_bindings.ts";
import type { GamepadLike } from "../devices/device_targets.ts";
import { InputRuntime } from "../input_runtime.ts";
import type { InputClock } from "../input_state.ts";
import { resolveInputOptions } from "../resolve_input_options.ts";

/** A dispatched fake event: the init fields plus a preventDefault spy. */
export type FakeEvent = Record<string, unknown> & {
  readonly type: string;
  defaultPrevented: boolean;
  preventDefault(): void;
};

type Listener = (event: Event) => void;

/** An EventTarget fake that records listeners and their options. */
export class FakeEventTarget {
  readonly listeners = new Map<string, Set<Listener>>();
  readonly listenerOptions = new Map<string, unknown>();

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: unknown,
  ): void {
    if (listener === null) return;
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener as Listener);
    this.listeners.set(type, set);
    this.listenerOptions.set(type, options);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (listener === null) return;
    this.listeners.get(type)?.delete(listener as Listener);
  }

  /** Number of listeners still registered, over every type. */
  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  /** Call every listener of `type` with a fake event built from `init`. */
  dispatch(type: string, init: Record<string, unknown> = {}): FakeEvent {
    const event: FakeEvent = {
      ...init,
      type,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
    };
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event as unknown as Event);
    }
    return event;
  }
}

/** A fake canvas: 800x600 at (100, 50), with a requestPointerLock spy and a style object. */
export class FakeCanvas extends FakeEventTarget {
  pointerLockRequests = 0;
  /** How often getBoundingClientRect was called (each call forces a layout in a browser). */
  rectReads = 0;
  readonly style: { touchAction?: string } = {};

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    this.rectReads += 1;
    return { left: 100, top: 50, width: 800, height: 600 };
  }

  requestPointerLock(): void {
    this.pointerLockRequests += 1;
  }
}

/** A dual-rumble actuator spy: records every playEffect and reset call. */
export class FakeActuator {
  readonly effects: { type: string; duration: number; strong: number; weak: number }[] = [];
  resets = 0;
  /** When set, playEffect rejects with it. */
  rejectWith: unknown = undefined;

  playEffect(
    type: "dual-rumble",
    params: { duration: number; strongMagnitude: number; weakMagnitude: number },
  ): Promise<unknown> {
    this.effects.push({
      type,
      duration: params.duration,
      strong: params.strongMagnitude,
      weak: params.weakMagnitude,
    });
    return this.rejectWith === undefined
      ? Promise.resolve("complete")
      : Promise.reject(this.rejectWith);
  }

  reset(): Promise<unknown> {
    this.resets += 1;
    return Promise.resolve("complete");
  }
}

/** A mutable standard-mapping gamepad with 17 buttons and 4 axes, all released. */
export class FakeGamepad implements GamepadLike {
  connected = true;
  mapping = "standard";
  /** null: a pad without rumble (set a FakeActuator to give it one). */
  vibrationActuator: FakeActuator | null = null;
  axes: number[] = [0, 0, 0, 0];
  buttons: { pressed: boolean; value: number }[] = Array.from(
    { length: 17 },
    () => ({ pressed: false, value: 0 }),
  );

  /** Press or release button `index` (value 1 / 0, or the given analog value). */
  set(index: number, pressed: boolean, value: number = pressed ? 1 : 0): this {
    this.buttons[index] = { pressed, value };
    return this;
  }
}

/** A minimal DOM element fake for the Overlay controls. */
export class FakeElement extends FakeEventTarget {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  /** Inline styles; `setProperty` stores CSS variables under their name ("--toy-touch-size"). */
  readonly style: FakeStyle = fakeStyle();
  /** The box getBoundingClientRect reports (default 800x600 at (100, 50), like FakeCanvas). */
  rect = { left: 100, top: 50, width: 800, height: 600 };
  parent: FakeElement | null = null;
  textContent = "";
  type = "";

  constructor(tagName: string, ownerDocument: FakeDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { ...this.rect };
  }

  /** Every descendant with this attribute (and value, if given), depth-first. */
  findAll(attribute: string, value?: string): FakeElement[] {
    const found: FakeElement[] = [];
    for (const child of this.children) {
      const own = child.getAttribute(attribute);
      if (own !== null && (value === undefined || own === value)) found.push(child);
      found.push(...child.findAll(attribute, value));
    }
    return found;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (this.parent === null) return;
    const siblings = this.parent.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parent = null;
  }

  /** Depth-first search for the first descendant with this attribute (and value, if given). */
  find(attribute: string, value?: string): FakeElement | undefined {
    for (const child of this.children) {
      const own = child.getAttribute(attribute);
      if (own !== null && (value === undefined || own === value)) return child;
      const deeper = child.find(attribute, value);
      if (deeper !== undefined) return deeper;
    }
    return undefined;
  }
}

/** Inline styles of a fake element: CSS variables are set and removed by name. */
type FakeStyle = Record<string, string> & {
  setProperty(name: string, value: string): void;
  removeProperty(name: string): void;
};

/** A style object whose `setProperty` writes the property like a plain assignment. */
function fakeStyle(): FakeStyle {
  const style = {} as FakeStyle;
  Object.defineProperty(style, "setProperty", {
    enumerable: false,
    value: (name: string, value: string) => {
      style[name] = value;
    },
  });
  Object.defineProperty(style, "removeProperty", {
    enumerable: false,
    value: (name: string) => {
      delete style[name];
    },
  });
  return style;
}

/** The document a {@link FakeElement} belongs to. */
export class FakeDocument {
  /** The root element, whose computed font size is `rootFontSizePx`. */
  readonly documentElement: FakeElement;
  /** The window, with a `getComputedStyle` that only knows the root font size. */
  readonly defaultView: { getComputedStyle(element: unknown): { fontSize: string } };

  constructor(rootFontSizePx = 16) {
    this.documentElement = new FakeElement("html", this);
    this.defaultView = { getComputedStyle: () => ({ fontSize: `${rootFontSizePx}px` }) };
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }
}

/**
 * A fake Overlay root element (cast to HTMLElement where the API wants one); its document's root
 * font size is `rootFontSizePx` (the browser default 16 unless given).
 */
export function fakeOverlay(rootFontSizePx = 16): FakeElement {
  return new FakeDocument(rootFontSizePx).createElement("div");
}

/** A phase you can set by hand, standing in for the World. */
export interface FakeWorld {
  phase: Phase | null;
}

/** A hand-driven clock with the fields InputRuntime reads (`tick` is the next Tick, like `time`). */
export class FakeClock implements InputClock {
  readonly tickRate: number;
  readonly fixedDelta: number;
  tick = 0;
  frame = 0;
  delta = 0;
  realDelta = 0;
  alpha = 1;
  scale = 1;
  paused = false;

  constructor(tickRate = 60) {
    this.tickRate = tickRate;
    this.fixedDelta = 1 / tickRate;
  }

  get elapsed(): number {
    return this.tick * this.fixedDelta;
  }
}

/**
 * An InputRuntime over resolved `options`, with a hand-driven phase, a fake clock and Frame/Tick
 * helpers. Ticks advance like the Simulation's: `clock.tick` is the Tick being latched inside
 * `frame()`'s Tick phases and is incremented after each one.
 */
export function createTestInput(options: InputOptions = {}, tickRate = 60): {
  readonly input: InputRuntime;
  readonly world: FakeWorld;
  readonly clock: FakeClock;
  /** Run the input phase (poll) and then `ticks` latches, as the Simulation does for one Frame. */
  frame(ticks?: number, inspect?: () => void): void;
  /** Read inside a Tick phase. */
  inTick<T>(read: () => T): T;
} {
  const world: FakeWorld = { phase: null };
  const clock = new FakeClock(tickRate);
  const input = new InputRuntime(world, resolveInputOptions(options), clock);
  return {
    input,
    world,
    clock,
    frame(ticks = 0, inspect) {
      world.phase = "input";
      clock.frame += 1;
      input.pollFrame();
      for (let i = 0; i < ticks; i++) {
        world.phase = "preTick";
        input.latchTick();
        world.phase = "tick";
        try {
          inspect?.();
        } finally {
          clock.tick += 1;
        }
      }
      world.phase = null;
    },
    inTick(read) {
      const previous = world.phase;
      world.phase = "tick";
      try {
        return read();
      } finally {
        world.phase = previous;
      }
    },
  };
}
