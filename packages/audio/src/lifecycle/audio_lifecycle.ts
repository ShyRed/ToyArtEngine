/**
 * The audio lifecycle (AUD-01, M14 contract §3, ADR 0092): no `AudioContext` before the first
 * `pointerdown`/`keydown`/`touchend`; the context is created and resumed inside that handler;
 * hidden pages suspend it. States: `unavailable`, `locked`, `starting`, `running`, `suspended`.
 *
 * @module
 */

import type { AudioLifecycleEnvironment } from "../audio_api.ts";
import type { AudioState } from "../audio_types.ts";

/** The gestures that unlock audio. */
const GESTURES = ["pointerdown", "keydown", "touchend"] as const;
/** Gesture listener options: capture so a handler that stops propagation cannot block audio. */
const GESTURE_OPTIONS: AddEventListenerOptions = { capture: true, passive: true };

/** The browser environment, or null without `window`/`AudioContext`. */
export function browserLifecycleEnvironment(): AudioLifecycleEnvironment | null {
  const scope = globalThis as {
    window?: Window;
    document?: Document;
    AudioContext?: typeof AudioContext;
  };
  const Context = scope.AudioContext;
  if (scope.window === undefined || typeof Context !== "function") return null;
  return {
    window: scope.window,
    document: scope.document ?? null,
    createContext: () => new Context({ latencyHint: "interactive" }),
  };
}

/** Drives the lifecycle state machine over an injectable environment. */
export class AudioLifecycle {
  readonly #environment: AudioLifecycleEnvironment | null;
  readonly #listeners = new Set<(state: AudioState) => void>();
  readonly #contextListeners = new Set<(context: AudioContext) => void>();
  #state: AudioState;
  #context: AudioContext | null = null;
  #runtimeReady = false;
  #gesturesInstalled = false;
  #started = false;
  #disposed = false;
  #failed = false;

  /** `environment` null (or without `createContext`) = unavailable forever. */
  constructor(environment: AudioLifecycleEnvironment | null) {
    const available = environment !== null && environment.window !== null &&
      environment.createContext !== null;
    this.#environment = available ? environment : null;
    this.#state = available ? "locked" : "unavailable";
  }

  /** False when audio can never run in this environment. */
  get available(): boolean {
    return this.#environment !== null && !this.#failed;
  }

  /** The current state. */
  get state(): AudioState {
    return this.#state;
  }

  /** The context once the first gesture created it. */
  get context(): AudioContext | null {
    return this.#context;
  }

  /** Calls `listener` on every state change; returns the unsubscribe function. */
  onStateChange(listener: (state: AudioState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Calls `listener` once the context exists (at once when it already does). */
  onContext(listener: (context: AudioContext) => void): () => void {
    if (this.#context !== null) listener(this.#context);
    else this.#contextListeners.add(listener);
    return () => this.#contextListeners.delete(listener);
  }

  /** Installs the gesture and visibility listeners (no-op when unavailable or started). */
  start(): void {
    if (this.#environment === null || this.#started || this.#disposed) return;
    this.#started = true;
    this.#installGestures();
    this.#environment.document?.addEventListener("visibilitychange", this.#onVisibility);
  }

  /** The runtime module has loaded: `starting` becomes `running` once the context runs. */
  setRuntimeReady(): void {
    this.#runtimeReady = true;
    this.#update();
  }

  /**
   * Audio can no longer run (the runtime module failed to load): the state becomes `unavailable`,
   * gestures no longer unlock, and a context already created is closed. No-op once the runtime is
   * ready.
   */
  fail(): void {
    if (this.#failed || this.#runtimeReady || this.#environment === null) return;
    this.#failed = true;
    this.#removeGestures();
    this.#contextListeners.clear();
    const context = this.#context;
    if (context !== null) {
      context.removeEventListener("statechange", this.#onStateChange);
      context.close().catch(() => {});
    }
    this.#setState("unavailable");
  }

  /**
   * Removes every listener and closes the context this lifecycle created: a closed context halts
   * every node (live worklet processors included) and releases the output device.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#removeGestures();
    this.#environment?.document?.removeEventListener("visibilitychange", this.#onVisibility);
    this.#context?.removeEventListener("statechange", this.#onStateChange);
    this.#listeners.clear();
    this.#contextListeners.clear();
    if (this.#context !== null && this.#context.state !== "closed") {
      this.#context.close().catch(() => {});
    }
  }

  #hidden(): boolean {
    return this.#environment?.document?.visibilityState === "hidden";
  }

  #onGesture = (): void => {
    const environment = this.#environment;
    if (environment === null || this.#disposed || this.#failed || this.#hidden()) return;
    if (this.#context === null) {
      let context: AudioContext;
      try {
        context = environment.createContext!();
      } catch {
        this.#removeGestures();
        this.#setState("unavailable");
        return;
      }
      this.#context = context;
      context.addEventListener("statechange", this.#onStateChange);
      this.#resume();
      this.#update();
      for (const listener of [...this.#contextListeners]) listener(context);
      this.#contextListeners.clear();
      return;
    }
    if (this.#context.state !== "running") this.#resume();
  };

  #onStateChange = (): void => this.#update();

  #onVisibility = (): void => {
    const context = this.#context;
    if (context === null || this.#disposed || this.#failed) return;
    if (this.#hidden()) {
      context.suspend().catch(() => {});
    } else {
      this.#resume();
    }
    this.#update();
  };

  #resume(): void {
    this.#context?.resume().catch(() => {});
  }

  #update(): void {
    const context = this.#context;
    if (context === null || this.#disposed || this.#failed) return;
    const contextState = context.state as string;
    let next: AudioState;
    if (this.#hidden()) next = "suspended";
    else if (contextState === "running") next = this.#runtimeReady ? "running" : "starting";
    else if (contextState === "interrupted" || this.#state === "running") next = "suspended";
    else if (this.#state === "suspended" && contextState !== "running") next = "suspended";
    else next = "starting";
    // Gestures retry the resume until the context runs (Safari interruptions included).
    if (contextState === "running") this.#removeGestures();
    else if (!this.#hidden()) this.#installGestures();
    this.#setState(next);
  }

  #setState(state: AudioState): void {
    if (state === this.#state) return;
    this.#state = state;
    for (const listener of [...this.#listeners]) listener(state);
  }

  #installGestures(): void {
    const window = this.#environment?.window;
    if (window === null || window === undefined || this.#gesturesInstalled) return;
    this.#gesturesInstalled = true;
    for (const type of GESTURES) window.addEventListener(type, this.#onGesture, GESTURE_OPTIONS);
  }

  #removeGestures(): void {
    const window = this.#environment?.window;
    if (window === null || window === undefined || !this.#gesturesInstalled) return;
    this.#gesturesInstalled = false;
    for (const type of GESTURES) window.removeEventListener(type, this.#onGesture, GESTURE_OPTIONS);
  }
}
