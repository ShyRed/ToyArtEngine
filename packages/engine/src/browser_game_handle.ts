/**
 * The browser Game handle (§8.3 of docs/architecture/m01-runtime-api.md, §10.1 of
 * docs/architecture/m02-runtime-api.md): starts the renderer while every Plugin loads, mounts the
 * canvas and the Overlay root, attaches devices (vibration included), installs `window.__toyart`
 * when allowed, runs the animation-frame loop and prewarms the renderer after Level loads (M03
 * §11.4; start() resolves once the first Level is compiled).
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Simulation } from "@toyart/core";
import { attachDevices } from "@toyart/input";
import type { Renderer, RenderPlugin } from "@toyart/render";
import { createDebugHandle, type DebugHandle } from "./dev/debug_handle.ts";
import { createDebugOverlay, type DebugOverlay } from "./dev/debug_overlay.ts";
import { engineErrors } from "./engine_errors.ts";
import type { BrowserGame } from "./game.ts";
import { GameHandle } from "./game_handle.ts";
import type { BrowserGameOptions } from "./game_options.ts";
import type { LevelPrewarm } from "./level_prewarm.ts";
import type { LogBook } from "./log_book.ts";
import { isTouchDevice, type ResolvedBrowser } from "./resolve_options.ts";

const engineLog = getLogger("engine");

/**
 * Largest real delta, in seconds, the loop passes to one Frame. A longer gap (a debugger pause, a
 * background tab that still got a late frame) would otherwise reach every frame-phase System as
 * `ctx.dt`; the catch-up cap only limits Ticks.
 */
export const MAX_FRAME_DELTA_SECONDS = 0.25;

/** A Game in a browser page. */
export class BrowserGameHandle extends GameHandle implements BrowserGame {
  readonly kind = "browser" as const;
  readonly renderer: Renderer;
  readonly debug: DebugHandle;

  readonly #options: BrowserGameOptions;
  readonly #resolved: ResolvedBrowser;
  readonly #renderPlugin: RenderPlugin;
  readonly #overlayRef: { current: DebugOverlay | null };
  readonly #prewarm: LevelPrewarm;
  #overlayRoot: HTMLElement | null = null;
  /** The container's window: keyboard target and home of window.__toyart. */
  #view: Window | null = null;
  #detachDevices: (() => void) | null = null;
  #frameRequest: number | null = null;
  #lastFrameTime: number | null = null;
  #stopWatchingVisibility: (() => void) | null = null;

  constructor(
    simulation: Simulation,
    logBook: LogBook,
    options: BrowserGameOptions,
    resolved: ResolvedBrowser,
    renderPlugin: RenderPlugin,
    overlayRef: { current: DebugOverlay | null },
    prewarm: LevelPrewarm,
  ) {
    const renderer = renderPlugin.renderer;
    if (renderer === undefined) throw new Error("render Plugin in browser mode has no renderer");
    super(simulation, logBook, options.level, renderer);
    this.renderer = renderer;
    this.#options = options;
    this.#resolved = resolved;
    this.#renderPlugin = renderPlugin;
    this.#overlayRef = overlayRef;
    this.#prewarm = prewarm;
    this.debug = createDebugHandle(
      overlayRef,
      resolved.debug,
      this.world.resource("debugDraw"),
      this.world.resource("physics"),
    );
  }

  async openEditor(): Promise<void> {
    this.assertUsable("openEditor()");
    if (this.#options.editor !== true) {
      throw engineErrors.editorDisabled({ method: "openEditor()" });
    }
    const editor = await import("@toyart/editor");
    engineLog.info(`${editor.editorInfo.name} has no Edit Mode yet (EDT features arrive in M08).`);
  }

  protected async startPlatform(): Promise<void> {
    const container = resolveContainer(this.#options.container);
    const view = container.ownerDocument.defaultView;
    if (view === null) throw engineErrors.containerNotFound({ container: "(a detached document)" });
    this.#view = view;
    if (view.getComputedStyle(container).position === "static") {
      container.style.position = "relative"; // the Overlay root is positioned over the canvas
    }

    const start = this.#renderPlugin.start;
    if (start === undefined) throw new Error("render Plugin in browser mode has no start()");
    // The renderer and every Plugin's load (Rapier) start together (M02 contract §10.1). Both are
    // awaited before a failure is rethrown, so the rollback never races a start still running.
    const [rendered, loaded] = await Promise.allSettled([
      start(this.world, container),
      this.simulation.load(),
    ]);
    if (rendered.status === "rejected") throw rendered.reason;
    if (loaded.status === "rejected") throw loaded.reason;
    if (this.isStopped) return;

    const overlayRoot = container.ownerDocument.createElement("div");
    overlayRoot.setAttribute("data-toyart-overlay", "");
    overlayRoot.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;";
    container.append(overlayRoot);
    this.#overlayRoot = overlayRoot;

    const canvas = this.renderer.canvas;
    if (canvas === null) throw new Error("the renderer started without a canvas");
    this.#detachDevices = attachDevices(this.world, {
      keyboard: view,
      pointer: canvas,
      overlay: overlayRoot,
      getGamepads: () => view.navigator.getGamepads?.() ?? [],
      isTouchDevice: isTouchDevice(),
      vibrate: typeof view.navigator.vibrate === "function"
        ? view.navigator.vibrate.bind(view.navigator)
        : undefined,
    });

    this.#overlayRef.current = createDebugOverlay(
      overlayRoot,
      {
        world: this.world,
        time: this.time,
        renderer: this.renderer,
        physics: this.physics,
        style: this.style,
        rebuilds: () => this.logBook.codeCount("TAE2013"),
      },
      { visible: this.debug.overlay, bindDebugKeys: this.#resolved.debug },
    );

    if (this.#resolved.automation) view.__toyart = this.automation;

    const renderer = this.renderer;
    this.#prewarm.attach(() => renderer.prewarm());
    this.loadInitialLevel();
    this.#startLoop(view.document);
    // The first Level compiles through the scene pass before start() resolves (M03 §11.4).
    await this.#prewarm.idle();
  }

  /** Undo what start() attached, the renderer and its canvas included; a retry recreates them. */
  protected rollBackStart(): void {
    this.#teardown();
    this.#renderPlugin.stop?.();
  }

  protected stopPlatform(): void {
    this.#teardown();
    this.#renderPlugin.stop?.();
  }

  /** Cancel the loop, detach devices, remove window.__toyart, the debug overlay and the Overlay root. */
  #teardown(): void {
    this.#prewarm.attach(null);
    if (this.#frameRequest !== null) cancelAnimationFrame(this.#frameRequest);
    this.#frameRequest = null;
    this.#stopWatchingVisibility?.();
    this.#stopWatchingVisibility = null;
    this.#detachDevices?.();
    this.#detachDevices = null;
    if (this.#view !== null && this.#view.__toyart === this.automation) delete this.#view.__toyart;
    void this.debug.overlay; // remember an F3 toggle before the overlay goes away
    this.#overlayRef.current?.dispose();
    this.#overlayRef.current = null;
    this.#overlayRoot?.remove();
    this.#overlayRoot = null;
  }

  /**
   * requestAnimationFrame calls advance(rafDelta). The delta is capped at
   * {@link MAX_FRAME_DELTA_SECONDS}, and the first Frame after the page becomes visible again gets
   * delta 0, so returning to a background tab neither floods frame Systems with a huge `dt` nor
   * logs TAE1105. The loop ends when the Game stopped, also when a System called stop().
   */
  #startLoop(pageDocument: Document): void {
    const onVisibilityChange = () => {
      if (pageDocument.visibilityState === "visible") this.#lastFrameTime = null;
    };
    pageDocument.addEventListener("visibilitychange", onVisibilityChange);
    this.#stopWatchingVisibility = () =>
      pageDocument.removeEventListener("visibilitychange", onVisibilityChange);

    const frame = (now: number) => {
      this.#frameRequest = null;
      const elapsed = this.#lastFrameTime === null ? 0 : (now - this.#lastFrameTime) / 1000;
      const delta = Math.min(elapsed, MAX_FRAME_DELTA_SECONDS);
      this.#lastFrameTime = now;
      let failed = false;
      try {
        this.simulation.advance(delta);
      } catch (error) {
        // Only the "throw" policy gets here (the browser default is "pause"): stop looping.
        failed = true;
        engineLog.error(
          isToyArtError(error)
            ? error
            : `The frame loop stopped: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        this.finishRequestedStop();
      }
      if (failed || this.isStopped) return;
      this.#frameRequest = requestAnimationFrame(frame);
    };
    this.#frameRequest = requestAnimationFrame(frame);
  }
}

/** The container element, or TAE9001. */
function resolveContainer(container: HTMLElement | string): HTMLElement {
  if (typeof container !== "string") return container;
  const element = typeof document === "undefined" ? null : document.querySelector(container);
  if (element === null || !(element instanceof HTMLElement)) {
    throw engineErrors.containerNotFound({ container });
  }
  return element;
}
