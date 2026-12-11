/**
 * The browser Game handle (§8.3 of docs/architecture/m01-runtime-api.md, §10.1 of
 * docs/architecture/m02-runtime-api.md): starts the renderer while every Plugin loads, mounts the
 * canvas and the Overlay root, hands the root to the ui runtime (M05 §16.1: layers, projector,
 * keyboard scope, reserved debug keys, `openOn` sources, dev keys behind the literal gate),
 * attaches devices (touch controls in the `touch` layer, vibration included), mounts the F3 panel
 * in the `dev` layer, registers render's Asset loaders, connects the dev content channel (M04
 * §10.9), installs `window.__toyart` and `window.toyart` when allowed, runs the animation-frame
 * loop (after the M06 session restore and Account settings, bounded by `restoreTimeoutMs`; Level
 * fade in the `fade` layer, end-of-Frame Asset disposal) and prewarms the renderer
 * after Level loads (M03 §11.4; start() resolves once the first Level is compiled).
 *
 * M18: start() completes the Capability Report (§6) while the renderer starts, corrects the start
 * Quality to the backend the renderer got (§8.3) and attaches the page side of platform services
 * (fullscreen, auto-pause, idle activity, memory warnings). The loop runs on every animation frame
 * but does Frame work only when the Frame Rate Cap says so (§7); every callback feeds the display
 * rate estimate, and the target fps goes to the renderer. The first worked Frame after start()
 * resolved is the first playable Frame (`__toyart.state().firstPlayableMs`).
 *
 * M21: the Level warm-up runs in the Loading Phases `baking` and `warmingUp` (§9.1), shown by the
 * loading Screen for Level loads after start(); with automation on, every Level load records a
 * generation load report (§18.1, `__toyart.generation.loadReport()`, its recorder loaded through
 * `import()`); `?nocache=1` starts with the Generation Cache off (§11.3).
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Simulation, workQueuesSeams } from "@toyart/core";
import { attachDevices } from "@toyart/input";
import { GamepadActivity } from "./frame_rate/gamepad_activity.ts";
import { waitForUiModules } from "./glue/ui_modules_wait.ts";
import { registerRenderAssetLoaders, type Renderer, type RenderPlugin } from "@toyart/render";
import type { ContentHotChannel } from "@toyart/assets";
import { createDebugHandle, type DebugHandle } from "./dev/debug_handle.ts";
import { createDebugOverlay, type DebugOverlay } from "./dev/debug_overlay.ts";
import { engineErrors } from "./engine_errors.ts";
import type { BrowserGame } from "./game.ts";
import { GameHandle } from "./game_handle.ts";
import type { BrowserGameOptions } from "./game_options.ts";
import { createLevelWarmUpRun, createLoadingSource, type LevelPrewarm } from "./level_prewarm.ts";
import { createGameLoadingSource } from "./glue/loading_source.ts";
import type { GenerationLoadRecorder, GenerationLoadReport } from "./generation/load_report.ts";
import { toyFigureModelsOf } from "./figures/toy_figure_models.ts";
import { sessionGenerationCacheOf } from "@toyart/procgen";
import { uiRuntimeInternal } from "@toyart/ui";
import { levelWiringOf } from "./level_wiring.ts";
import { createLevelFade, type FadeElement, type LevelFade } from "./glue/level_fade.ts";
import { createUiProjector } from "./glue/ui_projector.ts";
import { attachFontWiring, type FontWiring } from "./glue/font_wiring.ts";
import { attachUiWiring, type UiWiring } from "./glue/ui_wiring.ts";
import { type DevKeys, installDevKeys } from "./glue/dev_keys.ts";
import { toolDockStorageKey } from "./dev/tool_dock_state.ts";
import { installToyartGlobals, removeToyartGlobals } from "./toyart_global.ts";
import type { LogBook } from "./log_book.ts";
import { isTouchDevice, type ResolvedBrowser, resolveStartLevel } from "./resolve_options.ts";
import { type BrowserEditor, createBrowserEditor } from "./editor/browser_editor.ts";
import type { EditorControl, EditorControlInternal } from "./editor/editor_control.ts";
import type { HotLevelScripts } from "./hot/hot_level_scripts.ts";
import type { HotGlobals, ProjectHotReload } from "./hot/project_hot_reload.ts";
import { type ConnectionScreens, installConnectionScreens } from "./net/connection_screens.ts";
import { realtimeGlueOf } from "./net/realtime_glue.ts";
import { installServerNoticeToasts } from "./net/server_notice_toasts.ts";
import { FrameRateController, holdsPause } from "./frame_rate/frame_rate_controller.ts";
import { DisplayRateEstimator } from "./frame_rate/display_rate_estimator.ts";
import { installTouchGlue, type TouchGlue } from "./touch/touch_lazy.ts";
import { writeQualityAttribute } from "./quality_attribute.ts";
import { attachRenderEngineSeams } from "./glue/render_engine_seams.ts";
import { WorkFrames } from "./work/work_frames.ts";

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
  readonly editor: EditorControl;
  readonly frameRate: FrameRateController;

  readonly #options: BrowserGameOptions;
  readonly #resolved: ResolvedBrowser;
  readonly #renderPlugin: RenderPlugin;
  readonly #overlayRef: { current: DebugOverlay | null };
  readonly #prewarm: LevelPrewarm;
  #overlayRoot: HTMLElement | null = null;
  #fade: LevelFade | null = null;
  #disconnectContent: (() => void) | null = null;
  #uiWiring: UiWiring | null = null;
  #fonts: FontWiring | null = null;
  #devKeys: DevKeys | null = null;
  /** registerRenderAssetLoaders ran (a retried start must not register twice, TAE7006). */
  #loadersRegistered = false;
  /** The container's window: keyboard target and home of window.__toyart. */
  #view: Window | null = null;
  #detachDevices: (() => void) | null = null;
  /** M18 §5.3, §9.2: the profiler and the recovery-failed dialog on the renderer's seams. */
  #detachRenderSeams: (() => void) | null = null;
  /** The lazy touch controls (M18 §12.3). */
  #touchGlue: TouchGlue | null = null;
  /** Stops writing `data-toy-quality` on the Overlay root (M22). */
  #stopQualityAttribute: (() => void) | null = null;
  #frameRequest: number | null = null;
  #lastFrameTime: number | null = null;
  /** True when the last worked Frame ran under a relaxed Frame Rate Cap (its gap was intended). */
  #lastFrameRelaxed = false;
  /** The display rate from every animation frame (M18 §6). */
  readonly #displayRate = new DisplayRateEstimator();
  /** Pad activity while the loop is held still (M22 §13.2). */
  readonly #gamepadActivity = new GamepadActivity();
  /** The target fps last handed to the renderer (M18 §7). */
  #rendererTargetFps = 0;
  #rendererTargetRelaxed = false;
  /** Removes the page side of platform services (M18 §6). */
  #detachPlatform: (() => void) | null = null;
  /** The first worked Frame after start() is the first playable one (M18 §5.2). */
  #awaitingFirstPlayable = false;
  #firstPlayableMs: number | null = null;
  /** The generation load report of each Level load (M21 §18.1); automation only. */
  #loadRecorder: GenerationLoadRecorder | null = null;
  #stopWatchingVisibility: (() => void) | null = null;
  /** The in-game editor wiring (M08 §3). */
  readonly #editor: BrowserEditor;
  /** Behavior hot reload (M08 §18), dev server only. */
  #hot: ProjectHotReload | null = null;
  #removeHotGlobal: (() => void) | null = null;
  readonly #hotScripts: HotLevelScripts;
  /** The connection Screens (M09 §11.4), while the Game has realtime and they are not off. */
  #connectionScreens: ConnectionScreens | null = null;
  /** Stops showing Server Notices as toasts (M17 §5.3). */
  #stopNoticeToasts: (() => void) | null = null;
  /** The quiet Frames of `game.work.settle()`: this loop's worked Frames (M24 §3.2). */
  /** Settle's Frame source; each wait asks for a Frame, so a still or idle loop advances it. */
  readonly #workFrames = new WorkFrames(
    undefined,
    undefined,
    () => (this.frameRate as FrameRateController | undefined)?.requestFrame(),
  );

  constructor(
    simulation: Simulation,
    logBook: LogBook,
    options: BrowserGameOptions,
    resolved: ResolvedBrowser,
    renderPlugin: RenderPlugin,
    overlayRef: { current: DebugOverlay | null },
    prewarm: LevelPrewarm,
    hotScripts: HotLevelScripts,
  ) {
    const renderer = renderPlugin.renderer;
    if (renderer === undefined) throw new Error("render Plugin in browser mode has no renderer");
    super(
      simulation,
      logBook,
      resolveStartLevel(options),
      renderer,
      options.levels,
      options.project?.name ?? null,
    );
    this.renderer = renderer;
    this.#options = options;
    this.#resolved = resolved;
    this.#renderPlugin = renderPlugin;
    this.#overlayRef = overlayRef;
    this.#prewarm = prewarm;
    this.#hotScripts = hotScripts;
    workQueuesSeams(this.work).setNextFrame(this.#workFrames.next);
    // M18 §6, §7: the options were checked by createGame (TAE9047).
    this.platform.autoPause = options.platform?.autoPause ?? true;
    this.platform.orientationOption = options.platform?.orientation ?? "any";
    this.frameRate = new FrameRateController(options.frameRateCap, {
      displayHz: () => this.platform.displayHz,
      lowOnCoarsePointer: () =>
        renderer.quality === "low" && this.platform.capabilities.coarsePointer,
      paused: () => this.time.paused || holdsPause(this.time.holds),
      focused: () => this.#view?.document.hasFocus() ?? true,
      editing: () => this.editor.mode === "edit",
      // M22 §13.2: a toast still expires (and a Server Notice shows) on a held-still title.
      uiBusy: () => this.ui.toasts.count > 0,
      // A connected Game keeps working Ticks even when something holds the loop still.
      online: () => this.room.status !== "offline",
    });
    // ?profile (M18 §5.2): the first Frames are measured too.
    if (resolved.profile !== false) {
      void this.profiler.enable({ marks: resolved.profile === "marks" });
    }
    // M22 §12.2: the profiler starts hidden; a stored Tool Dock with its tab shows it again.
    this.debug = createDebugHandle(
      overlayRef,
      false,
      this.world.resource("debugDraw"),
      this.world.resource("physics"),
      this.renderer,
    );
    this.#editor = createBrowserEditor(this, options, () => this.#hot, {
      // M22 §12: the engine tool panels load with the dev panels (dev and automation builds).
      toolPanels: () => this.#devKeys?.toolPanels() ?? Promise.resolve([]),
    });
    this.editor = this.#editor.control;
  }

  openEditor(): Promise<void> {
    try {
      this.assertUsable("openEditor()");
    } catch (error) {
      return Promise.reject(error);
    }
    return this.editor.open();
  }

  protected override editorControl(): EditorControlInternal {
    return this.#editor.control;
  }

  protected override automationActivity(): void {
    // Undefined while the base constructor runs.
    (this.frameRate as FrameRateController | undefined)?.noteActivity();
  }

  protected override firstPlayableMs(): number | null {
    return this.#firstPlayableMs;
  }

  protected override generationLoadReport(): GenerationLoadReport | null {
    return this.#loadRecorder?.report() ?? null;
  }

  protected async startPlatform(): Promise<void> {
    const container = resolveContainer(this.#options.container);
    const view = container.ownerDocument.defaultView;
    if (view === null) throw engineErrors.containerNotFound({ container: "(a detached document)" });
    this.#view = view;
    if (view.getComputedStyle(container).position === "static") {
      container.style.position = "relative"; // the Overlay root is positioned over the canvas
    }

    // M24 §5.1: the automation entry loads alongside the renderer and the first Level.
    const automation = this.#resolved.automation ? this.loadAutomation() : null;
    automation?.catch(() => {}); // awaited (and rethrown) below, before window.__toyart is set
    // M22 §18: `__toyart.loadReport()` lists every resource fetched before the first playable
    // Frame; the default Resource Timing buffer keeps only 250 entries (= RESOURCE_TIMING_BUFFER_SIZE
    // of automation/page_load_report.ts, repeated so eager code does not import it).
    if (this.#resolved.automation) view.performance?.setResourceTimingBufferSize?.(5000);

    const start = this.#renderPlugin.start;
    if (start === undefined) throw new Error("render Plugin in browser mode has no start()");
    // The renderer and every Plugin's load (Rapier) start together (M02 contract §10.1). Both are
    // awaited before a failure is rethrown, so the rollback never races a start still running.
    // The page side of platform services loads and the WebGPU adapter query of the Capability
    // Report runs alongside (M18 §2.3, §6; the probe never rejects).
    const platformPage = import("./platform/browser_platform.ts");
    const gpuProbe = platformPage.then((page) => page.probePageGpu(view));
    const [rendered, loaded] = await Promise.allSettled([
      start(this.world, container),
      this.simulation.load(),
    ]);
    if (rendered.status === "rejected") throw rendered.reason;
    if (loaded.status === "rejected") throw loaded.reason;
    if (this.isStopped) return;
    const page = await platformPage;
    // Requests the start Quality correction without awaiting it: it settles in a Frame (§8.3).
    page.completeStartCapabilities({
      platform: this.platform,
      renderer: this.renderer,
      probe: await gpuProbe,
      view,
      predictedQuality: this.#resolved.quality,
    });
    if (this.isStopped) return;
    if (!this.#loadersRegistered) {
      registerRenderAssetLoaders(this.assets, this.renderer); // mesh and texture (M04 §12.2)
      this.#loadersRegistered = true;
    }

    const overlayRoot = container.ownerDocument.createElement("div");
    overlayRoot.setAttribute("data-toyart-overlay", "");
    overlayRoot.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;";
    container.append(overlayRoot);
    this.#overlayRoot = overlayRoot;

    // M05 §16.1: the ui runtime builds its layers in the root (reduce-motion attribute first, then
    // layers, BASE_CSS, <toy-glyph>, queued Screens, queued mounts).
    const ui = attachUiWiring({
      world: this.world,
      root: overlayRoot,
      container,
      window: view,
      document: view.document,
      projector: createUiProjector(this.renderer),
      debugKeys: this.#resolved.debug,
      editor: this.editor.available,
    });
    this.#uiWiring = ui;
    // M22 §4.4: the display and body fonts load now; the first playable Frame waits for them.
    this.#fonts = attachFontWiring({ ui: this.ui, work: this.work });

    const canvas = this.renderer.canvas;
    if (canvas === null) throw new Error("the renderer started without a canvas");
    this.#detachDevices = attachDevices(this.world, {
      keyboard: view,
      pointer: canvas,
      overlay: ui.layer("touch") as unknown as HTMLElement,
      keyboardScope: ui.keyboardScope,
      uiPointer: overlayRoot,
      getGamepads: () => view.navigator.getGamepads?.() ?? [],
      isTouchDevice: isTouchDevice(),
      vibrate: typeof view.navigator.vibrate === "function"
        ? view.navigator.vibrate.bind(view.navigator)
        : undefined,
    });

    // M18 §5.3, §9.2: GPU frame times reach the profiler; a recovery that gave up shows Reload;
    // §13.7: ?luminanceGuard=0 stops the guard's readback.
    this.#detachRenderSeams = attachRenderEngineSeams({
      seams: this.renderer.engineSeams,
      profiler: this.simulation.profiler,
      ui: this.ui,
      reload: () => view.location.reload(),
      luminanceGuard: this.#resolved.luminanceGuard,
    });
    // M21 §16: ?frozen=<s> freezes the render clock from the first Frame.
    if (this.#resolved.frozen !== null) this.renderer.time.freeze(this.#resolved.frozen);
    // M22 §19.2: `?locale` requests a locale like a Player's choice (qps in dev builds only).
    const urlLocale = this.#resolved.locale ?? null;
    if (urlLocale !== null) this.ui.localization.setLocale(urlLocale);
    // M22 §1 invariant 5: the Quality on the Overlay root (no pause blur at `low`).
    this.#stopQualityAttribute = writeQualityAttribute(this.ui, () => this.renderer.quality);

    // M18 §12.3: touch controls load lazily once they become visible; §12.6: sticky aim projects
    // Assist Targets through the renderer.
    this.#touchGlue = installTouchGlue({
      world: this.world,
      canvas: canvas as unknown as HTMLElement,
      layer: ui.layer("touch") as unknown as HTMLElement,
      settings: this.settings,
      ui: this.ui,
      renderer: this.renderer,
      haptics: this.haptics,
      isTouchDevice: isTouchDevice(),
    });
    const projector = createUiProjector(this.renderer);
    this.targetAssist.view = {
      projectEntity: (entity, offset, out) => projector.projectEntity(entity, offset, out),
      viewportWidth: () => overlayRoot.clientWidth,
      viewportHeight: () => overlayRoot.clientHeight,
    };

    // M20 §12.1: the co-op runtime (max > 1) attaches the extra Local Players' devices before the
    // first Frame; the view feeds the Tick framing's aspect and the off-screen arrows.
    this.localCoop.setView({
      aspect: () => (canvas.height > 0 ? canvas.width / canvas.height : 16 / 9),
      projector,
      viewportWidth: () => overlayRoot.clientWidth,
      viewportHeight: () => overlayRoot.clientHeight,
    });
    await this.localCoop.install({
      keyboard: view,
      pointer: canvas,
      getGamepads: () => view.navigator.getGamepads?.() ?? [],
      keyboardScope: ui.keyboardScope,
    });
    if (this.isStopped) return;

    // M22 §12.2: the profiler switch (F3 lives with the dev keys, F4 here) and its rows' source.
    const overlay = createDebugOverlay(
      view,
      {
        world: this.world,
        time: this.time,
        renderer: this.renderer,
        physics: this.physics,
        style: this.style,
        rebuilds: () => this.logBook.codeCount("TAE2013"),
        room: this.room,
        profiler: this.profiler,
        work: this.work,
      },
      { visible: this.debug.overlay, bindDebugKeys: this.#resolved.debug },
    );
    this.#overlayRef.current = overlay;

    this.#fade = createLevelFade(this.world, ui.layer("fade") as unknown as FadeElement);
    const realtime = realtimeGlueOf(this.world);
    if (realtime !== undefined && realtime.options.screens !== false) {
      this.#connectionScreens = installConnectionScreens(
        this.ui,
        realtime.room,
        realtime.options.screens,
      );
    }
    if (realtime !== undefined) {
      this.#stopNoticeToasts = installServerNoticeToasts(
        realtime.room,
        this.ui.toasts,
        realtime.options.serverNotices,
      );
    }
    if (this.#resolved.debug) {
      // Backquote, F2, Shift+F2 and F3 (M22 §12.3); the panels and the Tool Dock load on the
      // first press, or at once to restore a stored Tool Dock (gated inside, §15.2).
      const project = this.#options.project?.name ?? "game";
      const storage = pageStorage(view);
      this.#devKeys = installDevKeys(this.world, {
        keyboard: view,
        editing: () => this.editor.mode === "edit",
        overlay,
        restore: () => readStorage(storage, toolDockStorageKey(project)) !== null,
        host: () => ({
          game: this,
          devLayer: ui.layer("dev"),
          exitPointerLock: () => ui.exitPointerLock(),
          stylePresets: stylePresetIds(this.#options),
          overlay,
          project,
          storage,
          prefersLight: () => view.matchMedia?.("(prefers-color-scheme: light)").matches ?? false,
        }),
      });
    }
    // Dev builds only: Vite replaces import.meta.hot with undefined in production builds, so the
    // channel module (and the event name) never reach a production chunk (D15).
    // @ts-expect-error: Vite injects import.meta.hot in dev; Deno does not declare it.
    if (import.meta.hot) {
      const { connectContentChannel } = await import("./glue/content_channel.ts");
      const wiring = levelWiringOf(this.world);
      if (wiring !== undefined && !this.isStopped) {
        // @ts-expect-error: as above.
        const hot = import.meta.hot as ContentHotChannel;
        this.#disconnectContent = connectContentChannel(this.world, hot, wiring);
      }
      // M08 §18: the Project Definition's HMR update arrives through globalThis.__toyartHot.
      const reload = await import("./hot/project_hot_reload.ts");
      if (!this.isStopped) {
        this.#hot = reload.createProjectHotReload(this.simulation, this.#hotScripts);
        this.#removeHotGlobal = reload.installToyartHot(view as HotGlobals, this.#hot);
      }
    }
    // M08 §3.3: F1 toggles the editor through a DOM listener (Ticks may be held in Edit Mode).
    this.#editor.attach({ keyboard: view, container, editorLayer: () => ui.layer("editor") });

    if (automation !== null) {
      const loaded = await automation;
      if (this.isStopped) return;
      installToyartGlobals(view, loaded);
    }
    this.#detachPlatform = page.installBrowserPlatform({
      view,
      container,
      platform: this.platform,
      frameRate: this.frameRate,
      time: this.time,
      offline: () => this.room.status === "offline",
      emitVisibility: (visible) => this.events.emit("pageVisibilityChanged", { visible }),
      textureBytes: () => this.assets.stats().bytes.texture,
    });

    const renderer = this.renderer;
    // M21 §11.3: ?nocache=1 starts the session with the Generation Cache off.
    if (this.#resolved.generationCache === false) this.generation.cache = false;
    // PERF-14: the cache opens while the Level loads, before its first lookup.
    else sessionGenerationCacheOf(this.world).prepare();
    // M21 §9.1: generation, figures and bakes first, then the Pipeline Warm-up through the
    // renderer; each Level load is timed for its load report (§18.1).
    const generation = this.generation;
    const figures = toyFigureModelsOf(this.world);
    if (this.#resolved.automation) {
      const { createGameLoadRecorder } = await import("./generation/load_report_wiring.ts");
      this.#loadRecorder = createGameLoadRecorder(
        this.world,
        renderer,
        () => this.#firstPlayableMs,
      );
    }
    const recorder = this.#loadRecorder ?? undefined;
    this.#prewarm.attach(
      createLevelWarmUpRun(
        {
          // M24 §3.3: not generation.whenIdle(), which drains Texture Bakes and Impostors.
          generationIdle: () => generation.whenContentIdle(),
          figuresIdle: () => figures.whenIdle(),
          // Cache hits only: misses render after the first playable Frame (M21 §11.2).
          bakesIdle: () => renderer.bakes.whenCached(),
          warmUp: () => renderer.prewarm(),
        },
        recorder === undefined ? undefined : { recorder, now: () => performance.now() },
      ),
      recorder,
    );
    await this.loadInitialLevel();
    // M06 §13.3: the Account's settings apply before Frame 1 (bounded by restoreTimeoutMs).
    await this.awaitAccountRestore();
    if (this.isStopped) return;
    await this.#fonts?.ready(); // at most FONT_LOAD_WAIT_S, then the fallback shows
    // M22 §2.3: the ui modules loading on demand (the German engine table, area style sheets of
    // widgets built so far) arrive before Frame 1, so it shows their texts and styles; at most
    // UI_MODULES_WAIT_S, then a late module re-localizes or restyles in place.
    await waitForUiModules(uiRuntimeInternal(this.ui).modulesQueue);
    if (this.isStopped) return;
    this.#startLoop(view.document);
    // The first Level compiles through the scene pass before start() resolves (M03 §11.4).
    await this.#prewarm.idle();
    this.#awaitingFirstPlayable = this.#firstPlayableMs === null;
    // Later Level loads show their Loading Phases until the warm-up is done (M21 §9.1); the
    // start-up load never shows the loading Screen (M05 §12.5).
    if (!this.isStopped) {
      const level = this.world.resource("level");
      const internal = uiRuntimeInternal(this.ui);
      // M22 §4.4, §13.3: the Screen also waits for the fonts and names the Level when it can.
      internal.setLoadingSource(createGameLoadingSource({
        base: createLoadingSource(() => level.progress, this.#prewarm),
        levelId: () => level.pending ?? level.currentId,
        strings: this.ui.localization,
        fonts: internal.fontsQueue,
      }));
    }
  }

  /** Undo what start() attached, the renderer and its canvas included; a retry recreates them. */
  protected rollBackStart(): void {
    this.#teardown();
    this.#renderPlugin.stop?.();
  }

  protected stopPlatform(): void {
    this.#editor.dispose(); // the session unmounts before the Overlay goes away
    this.#teardown();
    this.#renderPlugin.stop?.();
  }

  /**
   * Cancel the loop, detach devices and the content channel, remove the globals, F1, the hot
   * reload global, the dev keys and panels, the fade, the debug overlay, the ui wiring (Overlay
   * layers) and the Overlay root.
   */
  #teardown(): void {
    this.localCoop.setView(null);
    this.#prewarm.attach(null);
    if (this.#frameRequest !== null) cancelAnimationFrame(this.#frameRequest);
    this.#frameRequest = null;
    this.#stopWatchingVisibility?.();
    this.#stopWatchingVisibility = null;
    this.#detachPlatform?.();
    this.#detachPlatform = null;
    this.#editor.detach();
    this.#removeHotGlobal?.();
    this.#removeHotGlobal = null;
    this.#hot = null;
    this.#devKeys?.dispose();
    this.#devKeys = null;
    this.#touchGlue?.dispose();
    this.#touchGlue = null;
    this.#stopQualityAttribute?.();
    this.#stopQualityAttribute = null;
    this.#detachRenderSeams?.();
    this.#detachRenderSeams = null;
    this.targetAssist.view = null;
    this.#detachDevices?.();
    this.#detachDevices = null;
    this.#disconnectContent?.();
    this.#disconnectContent = null;
    this.#fade?.dispose();
    this.#fade = null;
    this.#connectionScreens?.dispose();
    this.#connectionScreens = null;
    this.#stopNoticeToasts?.();
    this.#stopNoticeToasts = null;
    const automation = this.automation;
    if (this.#view !== null && automation !== null) removeToyartGlobals(this.#view, automation);
    void this.debug.overlay; // remember an F3 toggle before the overlay goes away
    this.#overlayRef.current?.dispose();
    this.#overlayRef.current = null;
    this.#fonts?.detach();
    this.#fonts = null;
    this.#uiWiring?.detach();
    this.#uiWiring = null;
    this.#overlayRoot?.remove();
    this.#overlayRoot = null;
  }

  /**
   * requestAnimationFrame calls advance(delta) on the callbacks the Frame Rate Cap lets work (M18
   * §7); the delta is the time since the last worked Frame, capped at
   * {@link MAX_FRAME_DELTA_SECONDS}, and the first Frame after the page becomes visible again gets
   * delta 0, so returning to a background tab neither floods frame Systems with a huge `dt` nor
   * logs TAE1105. Every callback feeds the display rate estimate. The loop ends when the Game
   * stopped, also when a System called stop().
   */
  #startLoop(pageDocument: Document): void {
    const onVisibilityChange = () => {
      this.#workFrames.visibilityChanged(); // M24 §3.2: the hidden-page fallback of settle
      if (pageDocument.visibilityState !== "visible") return;
      this.#lastFrameTime = null;
      this.#displayRate.reset();
      this.frameRate.resetClock();
      this.simulation.profiler.resetLongFrameClock(); // M23 §7.2: a hidden page is no Long Frame
    };
    pageDocument.addEventListener("visibilitychange", onVisibilityChange);
    this.#stopWatchingVisibility = () =>
      pageDocument.removeEventListener("visibilitychange", onVisibilityChange);

    const frame = (now: number) => {
      this.#frameRequest = null;
      if (this.#displayRate.sample(now)) this.platform.setDisplayHz(this.#displayRate.hz);
      // M22 §13.2: pads raise no events, so a held-still loop polls them for activity.
      if (this.frameRate.heldStill && this.#pollGamepads()) {
        this.frameRate.noteActivity();
      }
      if (!this.frameRate.shouldWork(now)) {
        this.#frameRequest = requestAnimationFrame(frame);
        return;
      }
      this.#sendTargetFps();
      const elapsed = this.#lastFrameTime === null ? 0 : (now - this.#lastFrameTime) / 1000;
      const delta = Math.min(elapsed, MAX_FRAME_DELTA_SECONDS);
      this.#lastFrameTime = now;
      // M23 §7.2: a gap the cap leaves on purpose (paused, unfocused, idle, still) is no Long
      // Frame, on its way in and on the first Frame back.
      const relaxed = this.frameRate.relaxed;
      if (relaxed || this.#lastFrameRelaxed) this.simulation.profiler.resetLongFrameClock();
      this.#lastFrameRelaxed = relaxed;
      let failed = false;
      try {
        this.simulation.advance(delta);
        this.assetSeams.endFrame(); // AST-10: after render.draw
        this.#fade?.update();
        this.#hot?.applyPending(); // M08 §18: at a Frame boundary, never inside a Tick
        this.#workFrames.worked(); // M24 §3.2: a quiet Frame of game.work.settle()
        if (this.#awaitingFirstPlayable) {
          this.#awaitingFirstPlayable = false;
          this.#firstPlayableMs = performance.now();
        }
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

  /** True when a pad is in use or changed since the last poll (see `gamepad_activity.ts`). */
  #pollGamepads(): boolean {
    const pads = this.#view?.navigator.getGamepads?.();
    return pads !== undefined && this.#gamepadActivity.poll(pads);
  }

  /**
   * Hands a changed target fps to the renderer, which judges frame times against it (M18 §7, §8).
   * The seam is optional so renderers without it (test doubles) keep working.
   */
  #sendTargetFps(): void {
    const target = this.frameRate.targetFps;
    const relaxed = this.frameRate.relaxed;
    if (target === this.#rendererTargetFps && relaxed === this.#rendererTargetRelaxed) return;
    this.#rendererTargetFps = target;
    this.#rendererTargetRelaxed = relaxed;
    this.renderer.engineSeams?.setTargetFps(target, relaxed);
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

/** The page's localStorage, or null where reading it throws (blocked storage). */
function pageStorage(view: Window): Storage | null {
  try {
    return view.localStorage ?? null;
  } catch {
    return null;
  }
}

/** `storage.getItem(key)`, null when it throws. */
function readStorage(storage: Storage | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Style Preset ids the dev tools panel offers: the shipped ones and the Game's own. */
function stylePresetIds(options: BrowserGameOptions): string[] {
  const ids = new Set<string>(["diorama", "storybook"]);
  for (const preset of options.stylePresets ?? []) ids.add(preset.id);
  return [...ids];
}
