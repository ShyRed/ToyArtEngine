/**
 * Perspective (M02 contract §3.2): how a Game World is viewed and constrained. Engine sets the
 * `perspective` Resource from `createGame({ perspective })` and per Level; render picks camera rigs
 * from it and physics derives Axis Locks from it.
 *
 * @module
 */

import { didYouMean } from "./errors/did_you_mean.ts";
import { coreErrors } from "./errors/core_errors.ts";

/** How a Game World is viewed and constrained (CONTEXT.md). Moved from engine; engine re-exports it. */
export type Perspective = "full3d" | "topDown" | "sideScroller";

/** Every Perspective, in documentation order. */
export const PERSPECTIVES: readonly Perspective[] = Object.freeze([
  "full3d",
  "topDown",
  "sideScroller",
]);

/** Resource "perspective": the current Perspective. Engine sets it from options and per Level. */
export interface PerspectiveState {
  readonly current: Perspective;
  /** Increments on every change, so derived state (Axis Locks, camera rigs) can compare cheaply. */
  readonly version: number;
  /**
   * Outside phases or inside a phase; takes effect at once. A value not in PERSPECTIVES throws
   * TAE1114 (did-you-mean). Same value: no version change.
   */
  set(perspective: Perspective): void;
}

/** True when `value` is one of {@link PERSPECTIVES}. */
export function isPerspective(value: unknown): value is Perspective {
  return typeof value === "string" && (PERSPECTIVES as readonly string[]).includes(value);
}

/** Throws TAE1114 (with did-you-mean) unless `value` is a Perspective. `site` names the caller. */
export function assertPerspective(value: unknown, site: string): asserts value is Perspective {
  if (isPerspective(value)) return;
  const text = String(value);
  throw coreErrors.invalidPerspective({
    value: text,
    site,
    candidates: didYouMean(text, PERSPECTIVES),
  });
}

/** The value behind the `perspective` Resource. */
class PerspectiveStore implements PerspectiveState {
  #current: Perspective;
  #version = 0;

  constructor(initial: Perspective) {
    this.#current = initial;
  }

  get current(): Perspective {
    return this.#current;
  }

  get version(): number {
    return this.#version;
  }

  set(perspective: Perspective): void {
    assertPerspective(perspective, "perspective.set()");
    if (perspective === this.#current) return;
    this.#current = perspective;
    this.#version += 1;
  }
}

/** Internal: a PerspectiveState starting at `initial` (version 0). corePlugin creates the Resource with it. */
export function createPerspectiveState(initial: Perspective): PerspectiveState {
  return new PerspectiveStore(initial);
}
