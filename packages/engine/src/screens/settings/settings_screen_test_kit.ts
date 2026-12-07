/**
 * The harness of the settings Screen exit test (tests only): a headless Game on the UI test
 * document with memory settings storage, the settings store re-attached to fake renderer, audio
 * and caption targets (ui, input, haptics and style stay the Game's own), the Account mirror over a
 * fake `AccountSettingsApi` whose debounce timer the test runs by hand, a fake keyboard for
 * rebinding capture, and the settings Screen open through `installDefaultScreens`.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import { getLogger, setLogLevel } from "@toyart/core";
import { attachDevices } from "@toyart/input";
import type { NetClient } from "@toyart/net";
import type { RenderAccessibility } from "@toyart/render";
import { defineScreen, type ScreenDefinition, type SubtitleOptions } from "@toyart/ui";
import { FakeCanvas, FakeEventTarget } from "../../../../input/src/testing/fakes.ts";
import { FakeUiDocument, type FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../../create_game.ts";
import type { FrameRateCap } from "../../frame_rate/frame_rate_cap.ts";
import type { HeadlessGame } from "../../game.ts";
import { ACCOUNT_SETTINGS_DEBOUNCE_MS, createSettingsMirror } from "../../net/settings_mirror.ts";
import type { SettingsDocument } from "../../settings/settings_format.ts";
import {
  memorySettingsStorage,
  type SettingsStorage,
  type SettingsStoreInternal,
} from "../../settings/settings_store.ts";
import { installDefaultScreensWith } from "../default_screens.ts";
import { screensContextOf } from "../screen_context.ts";

setLogLevel("physics", "error");
setLogLevel("core", "error");

/** What the fake renderer received. */
export interface FakeRendererState {
  quality: "low" | "medium" | "high";
  autoQuality: boolean;
  shakeScale: number;
  resolutionScale: number;
  /** Since M18: the accessibility knobs (High Contrast, Reduce Flashing, reduce motion). */
  readonly accessibility: RenderAccessibility;
  readonly dynamicResolution: { enabled: boolean; scale: number; ceiling: number };
}

/** The fake Game members the M18 appliers and rows reach (`gameLink`, Room, fullscreen). */
export interface FakeGameState {
  readonly targetAssist: { alwaysOn: boolean };
  readonly frameRate: { cap: FrameRateCap };
  /** The Room status the settings Screen and the Game Speed applier read (see `setRoom`). */
  readonly room: { status: string };
  readonly fullscreen: { active: boolean; requests: number };
  /** How often the stand-in touch layout Screen mounted. */
  readonly touchLayoutMounts: { count: number };
}

/** Options of {@link createSettingsScreenTest} (M18 rows). */
export interface SettingsScreenTestOptions {
  /** The Game's `input.toggleActions` (the Hold to toggle row shows with any). */
  readonly toggleActions?: readonly string[];
  /** Mount a Touch Control into the Overlay's `touch` layer (the touch rows show). */
  readonly touchShown?: boolean;
  /** Add a stand-in touch layout Screen (`engine.menu.touchLayout`) to the default Screens. */
  readonly touchLayoutScreen?: boolean;
  /** Give the host a platform whose capabilities allow fullscreen. */
  readonly fullscreen?: boolean;
}

/** A pending debounce timer of the Account mirror. */
interface PendingTimer {
  readonly id: number;
  readonly run: () => void;
}

/** The settings Screen under test and everything it reaches. */
export interface SettingsScreenTest extends Disposable {
  readonly game: HeadlessGame;
  readonly document: FakeUiDocument;
  readonly storage: SettingsStorage;
  readonly store: SettingsStoreInternal;
  readonly renderer: FakeRendererState;
  /** The last `applySettings` of the fake audio target. */
  readonly audio: { last: SettingsDocument["audio"] | null };
  /** The last calls of the fake captions target. */
  readonly captions: { subtitles: SubtitleOptions | null; soundCues: boolean | null };
  /** Canonical texts the fake `AccountSettingsApi.put` received. */
  readonly uploads: string[];
  /** The keyboard rebinding capture reads. */
  readonly keyboard: FakeEventTarget;
  /** Since M18: the fake Game members (aim assist, frame rate cap, Room status, fullscreen). */
  readonly fake: FakeGameState;
  /** Sets the Room status and notifies the Game Speed applier. */
  setRoom(status: string): void;
  /** The settings Screen's root. */
  root(): FakeUiElement;
  /** The control whose label has `labelKey` (`.toy-slider`, `.toy-stepper` or the switch). */
  control(labelKey: string): FakeUiElement;
  /** Selects a tab by clicking it, then runs a Frame. */
  openTab(id: string): void;
  /** Runs Frames: the ui flush and the end-of-Frame save. */
  frame(count?: number): void;
  /** Number of debounce timers waiting. */
  pendingUploads(): number;
  /** Runs the waiting debounce timer (exactly one must wait) and returns what it uploaded. */
  runUpload(): string;
  /** The stored text, parsed. */
  stored(): unknown;
}

/** Starts the harness (dispose it at the end). */
export function createSettingsScreenTest(
  options: SettingsScreenTestOptions = {},
): SettingsScreenTest {
  const storage = memorySettingsStorage();
  const document = new FakeUiDocument();
  const game = createGame({ headless: true, ui: { document }, settings: { storage } });
  const store = game.settings as SettingsStoreInternal;
  const renderer: FakeRendererState = {
    quality: "high",
    autoQuality: false,
    shakeScale: 1,
    resolutionScale: 1,
    accessibility: {
      tiltShiftScale: 1,
      cameraLagScale: 1,
      outlineScale: 1,
      outlineOpacityFloor: 0,
      flashIntensityScale: 1,
      bloomScale: 1,
    },
    dynamicResolution: { enabled: false, scale: 1, ceiling: 1 },
  };
  const roomListeners = new Set<() => void>();
  const fake: FakeGameState = {
    targetAssist: { alwaysOn: false },
    frameRate: { cap: "auto" },
    room: { status: "offline" },
    fullscreen: { active: false, requests: 0 },
    touchLayoutMounts: { count: 0 },
  };
  const linkedRoom = {
    get status() {
      return fake.room.status;
    },
    onChange(listener: () => void) {
      roomListeners.add(listener);
      return () => void roomListeners.delete(listener);
    },
  };
  if (options.toggleActions !== undefined) {
    const input = game.input as unknown as { options: object };
    Object.defineProperty(input, "options", {
      value: { ...input.options, toggleActions: options.toggleActions },
    });
  }
  const audio: SettingsScreenTest["audio"] = { last: null };
  const captions: SettingsScreenTest["captions"] = { subtitles: null, soundCues: null };
  store.attach({
    ui: game.ui,
    input: game.input,
    haptics: game.haptics,
    style: game.style,
    reducedMotionQuery: null,
    renderer: Object.assign(renderer, {
      setQuality(level: "low" | "medium" | "high") {
        renderer.quality = level;
        return Promise.resolve();
      },
    }),
    audio: { applySettings: (settings) => void (audio.last = structuredClone(settings)) },
    captions: {
      configureSubtitles: (options) => void (captions.subtitles = { ...options }),
      setSoundCues: (on) => void (captions.soundCues = on),
    },
    time: game.time,
    physics: game.physics,
    gameLink: {
      game: { targetAssist: fake.targetAssist, frameRate: fake.frameRate, room: linkedRoom },
    },
  });

  // The mirror's debounce timer runs by hand; every other timer is real.
  const pending: PendingTimer[] = [];
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let nextId = 1_000_000;
  globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms !== ACCOUNT_SETTINGS_DEBOUNCE_MS) return realSetTimeout(run, ms, ...rest);
    const id = nextId++;
    pending.push({ id, run });
    return id;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((id?: number) => {
    const index = pending.findIndex((timer) => timer.id === id);
    if (index >= 0) pending.splice(index, 1);
    else realClearTimeout(id);
  }) as typeof clearTimeout;

  const uploads: string[] = [];
  const client = {
    auth: { account: { id: "account-1", displayName: "Tester", guest: false } },
    accountSettings: {
      get: () => Promise.resolve(null),
      put: (text: string) => {
        uploads.push(text);
        return Promise.resolve();
      },
    },
  } as unknown as NetClient;
  const mirror = createSettingsMirror(client, store, getLogger("engine"), {});

  const keyboard = new FakeEventTarget();
  const detach = attachDevices(game.world, {
    keyboard,
    pointer: new FakeCanvas(),
    overlay: null,
    getGamepads: () => [],
    isTouchDevice: false,
  });
  if (options.touchShown === true) {
    game.ui.layer("touch")!.append(document.createElement("div"));
  }
  const platform = options.fullscreen !== true ? undefined : {
    capabilities: { ...game.platform.capabilities, fullscreen: true },
    fullscreen: {
      get active() {
        return fake.fullscreen.active;
      },
      request() {
        fake.fullscreen.requests++;
        fake.fullscreen.active = true;
        return Promise.resolve(true);
      },
      exit() {
        fake.fullscreen.active = false;
        return Promise.resolve();
      },
      toggle: () => Promise.resolve(false),
    },
  };
  const room = {
    ...game.room,
    get status() {
      return fake.room.status as typeof game.room.status;
    },
  };
  const screens = installDefaultScreensWith({
    world: game.world,
    ui: game.ui,
    settings: game.settings,
    input: game.input,
    room,
    net: null,
    localPlayers: game.localPlayers,
    renderer, // the Quality the Graphics tab shows before the Player chooses
    platform,
  }, { pause: false });
  if (options.touchLayoutScreen === true) {
    // Stream I's touch layout Screen stands in through the context's Screen table.
    const table = screensContextOf(game.world).screens as Record<string, ScreenDefinition<void>>;
    table["engine.menu.touchLayout"] = defineScreen({
      name: "engine.menu.touchLayout",
      doc: "A stand-in touch layout Screen.",
      mount: () => void fake.touchLayoutMounts.count++,
    });
  }
  screens.open("engine.menu.settings");
  game.step(1);

  const root = () => game.ui.slot("modal") as FakeUiElement;
  const frame = (count = 1) => game.step(count);
  return {
    game,
    document,
    storage,
    store,
    renderer,
    audio,
    captions,
    uploads,
    keyboard,
    fake,
    setRoom(status) {
      fake.room.status = status;
      for (const listener of [...roomListeners]) listener();
    },
    root,
    control(labelKey) {
      const label = root().querySelector(`.toy-settings__panel [data-toy-text="${labelKey}"]`);
      if (label === null) throw new Error(`no control labelled ${labelKey}`);
      return label.parentElement!;
    },
    openTab(id) {
      root().querySelector(`[role="tab"][data-toy-tab="${id}"]`)!.click();
      frame();
    },
    frame,
    pendingUploads: () => pending.length,
    runUpload() {
      if (pending.length !== 1) throw new Error(`${pending.length} upload timers wait`);
      pending.shift()!.run();
      return uploads[uploads.length - 1];
    },
    stored: () => JSON.parse(storage.get(store.key) ?? "null"),
    [Symbol.dispose]() {
      screens.dispose();
      mirror.dispose();
      detach();
      game.stop();
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
    },
  };
}

/** The canonical text of the store's current value (what storage and the Account receive). */
export function canonical(test: SettingsScreenTest): string {
  return formatDocument(test.store.value as never);
}
