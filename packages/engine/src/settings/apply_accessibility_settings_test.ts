/**
 * The M18 settings appliers (contract §3, §13, §19.2 "appliers per field"): every new field reaches
 * its engine knob at once — Text Scale, Colour Vision (Style Layer and Player Colours), High
 * Contrast (UI Theme and outlines), Reduce Flashing, reduce motion's renderer knobs, Hold to
 * Toggle, Game Speed (offline only, TAE9049 in a Room), Jump Assist, Aim Assist, dynamic
 * resolution, the frame rate cap and the Touch Layout — including the fields that wait for the
 * Game handle.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { DEFAULT_PHYSICS_ASSISTS } from "@toyart/physics";
import type { RenderAccessibility } from "@toyart/render";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { uiRuntimeInternal } from "@toyart/ui";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import type { FrameRateCap } from "../frame_rate/frame_rate_cap.ts";
import { JUMP_ASSIST, type SettingsGameTargets } from "./apply_accessibility_settings.ts";
import type { SettingsTarget } from "./apply_settings.ts";
import { DEFAULT_SETTINGS } from "./settings_format.ts";
import type { SettingsStoreInternal } from "./settings_store.ts";
import type { TouchLayoutSettings } from "@toyart/input";
import { coopLevel, slotCharacter } from "../local_coop/local_coop_test_kit.ts";

setLogLevel("physics", "error");

/** A fake Room whose status the test sets. */
class FakeRoom {
  status = "offline";
  readonly #listeners = new Set<() => void>();
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  set(status: string): void {
    this.status = status;
    for (const listener of [...this.#listeners]) listener();
  }
}

interface Harness extends Disposable {
  readonly game: HeadlessGame;
  readonly store: SettingsStoreInternal;
  readonly knobs: RenderAccessibility;
  readonly dynamicResolution: { enabled: boolean };
  readonly room: FakeRoom;
  readonly linked: { game: SettingsGameTargets | null };
  readonly linkedGame: { targetAssist: { alwaysOn: boolean }; frameRate: { cap: FrameRateCap } };
  readonly touch: TouchLayoutSettings[];
  readonly input: { toggleMode: boolean };
  /** One Frame: the per-Frame sync of the store. */
  frame(): void;
}

/** A headless Game whose settings store is re-attached to fake renderer, touch and Game targets. */
function harness(options: { readonly linked?: boolean } = {}): Harness {
  const game = createGame({ headless: true, ui: { document: new FakeUiDocument() } });
  const store = game.settings as SettingsStoreInternal;
  const knobs: RenderAccessibility = {
    tiltShiftScale: 1,
    cameraLagScale: 1,
    outlineScale: 1,
    outlineOpacityFloor: 0,
    flashIntensityScale: 1,
    bloomScale: 1,
  };
  const dynamicResolution = { enabled: false, scale: 1, ceiling: 1 };
  const room = new FakeRoom();
  const linkedGame = {
    targetAssist: { alwaysOn: false },
    frameRate: { cap: "auto" as FrameRateCap },
    room,
  };
  const linked: { game: SettingsGameTargets | null } = {
    game: options.linked === false ? null : linkedGame,
  };
  const touch: TouchLayoutSettings[] = [];
  const input = Object.assign(game.input, { toggleMode: false });
  const target: SettingsTarget = {
    ui: game.ui,
    input,
    haptics: game.haptics,
    style: game.style,
    reducedMotionQuery: null,
    renderer: {
      quality: "high",
      autoQuality: false,
      setQuality: () => Promise.resolve(),
      shakeScale: 1,
      resolutionScale: 1,
      accessibility: knobs,
      dynamicResolution,
    },
    time: game.time,
    physics: game.physics,
    gameLink: linked,
    touch: { setOverrides: (settings) => void touch.push(settings) },
  };
  store.attach(target);
  return {
    game,
    store,
    knobs,
    dynamicResolution,
    room,
    linked,
    linkedGame,
    touch,
    input,
    frame: () => store.flushToStorage(),
    [Symbol.dispose]: () => game.stop(),
  };
}

Deno.test("text scale and high contrast reach ui.theme; high contrast doubles gameplay outlines", () => {
  using test = harness();
  const { game, store, knobs } = test;
  store.update({ accessibility: { textScale: 1.5, highContrast: true } });
  assertEquals(game.ui.theme.textScale, 1.5);
  assertEquals(game.ui.theme.highContrast, true);
  assertEquals([knobs.outlineScale, knobs.outlineOpacityFloor], [2, 1]);
  store.update({ accessibility: { textScale: 1, highContrast: false } });
  assertEquals([game.ui.theme.textScale, game.ui.theme.highContrast], [1, false]);
  assertEquals([knobs.outlineScale, knobs.outlineOpacityFloor], [1, 0]);
});

Deno.test("colour vision pushes the colorVision.<mode> Style Layer and sets the Player Colours", async () => {
  using test = harness();
  const { game, store } = test;
  const layerIds = () => game.style.layers().map((layer) => layer.id);
  store.update({ accessibility: { colorVision: "protanopia" } });
  await store.settled();
  assertEquals(game.ui.theme.colorVision, "protanopia");
  assert(layerIds().includes("colorVision.protanopia"), layerIds().join());
  const info = game.style.layers().find((layer) => layer.id === "colorVision.protanopia")!;
  assertEquals(info.kind, "accessibility");
  store.update({ accessibility: { colorVision: "tritanopia" } });
  await store.settled();
  game.step(1); // a released layer leaves the stack in the next style evaluation
  assertEquals(layerIds().filter((id) => id.startsWith("colorVision.")), [
    "colorVision.tritanopia",
  ]);
  store.update({ accessibility: { colorVision: "off" } });
  await store.settled();
  game.step(1);
  assertEquals(layerIds().filter((id) => id.startsWith("colorVision.")), []);
  assertEquals(game.ui.theme.colorVision, "off");
  await uiRuntimeInternal(game.ui).themeLoaded();
});

Deno.test("reduce flashing halves flash intensity and bloom; reduce motion halves blur and camera lag", () => {
  using test = harness();
  const { store, knobs } = test;
  store.update({ accessibility: { reduceFlashing: true } });
  assertEquals([knobs.flashIntensityScale, knobs.bloomScale], [0.5, 0.5]);
  store.update({ accessibility: { reduceMotion: "on" } });
  assertEquals([knobs.tiltShiftScale, knobs.cameraLagScale], [0.5, 0.5]);
  store.update({ accessibility: { reduceFlashing: false, reduceMotion: "off" } });
  assertEquals([knobs.flashIntensityScale, knobs.bloomScale], [1, 1]);
  assertEquals([knobs.tiltShiftScale, knobs.cameraLagScale], [1, 1]);
});

Deno.test("hold to toggle sets input.toggleMode; jump assist sets physics.assists", () => {
  using test = harness();
  const { game, store, input } = test;
  store.update({ accessibility: { holdToToggle: true, jumpAssist: true } });
  assertEquals(input.toggleMode, true);
  assertEquals(game.physics.assists, JUMP_ASSIST);
  assertEquals(JUMP_ASSIST, { coyoteTimeScale: 2, jumpBufferScale: 1.5 });
  store.update({ accessibility: { holdToToggle: false, jumpAssist: false } });
  assertEquals(input.toggleMode, false);
  assertEquals(game.physics.assists, DEFAULT_PHYSICS_ASSISTS);
});

Deno.test("hold to toggle reaches Local Players 2-4, also those who join later", async () => {
  const level = coopLevel("holdToToggle", [slotCharacter(0, -3), slotCharacter(1, 3)]);
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 3 },
    settings: { storage: "memory" },
  });
  await game.start();
  await game.loadAutomation();
  try {
    const toggleOf = (slot: number) =>
      (game.localPlayers.input(slot) as unknown as { toggleMode: boolean }).toggleMode;
    game.automation!.localPlayers.join("none");
    game.settings.update({ accessibility: { holdToToggle: true } });
    assertEquals([toggleOf(0), toggleOf(1)], [true, true], "applied to every joined Player");
    game.automation!.localPlayers.join("none");
    game.step(1);
    assertEquals(toggleOf(2), true, "a drop-in join gets it on the next Frame");
    game.settings.update({ accessibility: { holdToToggle: false } });
    assertEquals([toggleOf(0), toggleOf(1), toggleOf(2)], [false, false, false]);
  } finally {
    game.stop();
  }
});

Deno.test("the frame rate cap setting's default auto keeps createGame({ frameRateCap })", () => {
  using test = harness({ linked: false });
  const { store, linked } = test;
  const frameRate = { cap: "30" as FrameRateCap, optionCap: "30" as FrameRateCap };
  linked.game = { frameRate };
  test.frame(); // the waiting field applies the Player's default "auto": the Game's cap stays
  assertEquals(frameRate.cap, "30");
  store.update({ graphics: { frameRateCap: "60" } });
  assertEquals(frameRate.cap, "60", "the Player chose");
  store.update({ graphics: { frameRateCap: "display" } });
  assertEquals(frameRate.cap, "display");
  store.update({ graphics: { frameRateCap: "auto" } });
  assertEquals(frameRate.cap, "30", "auto again: the Game's cap");
});

Deno.test("a colour vision layer that fails to load keeps the UI on the world's mode", async () => {
  using test = harness();
  const { game, store } = test;
  setLogLevel("engine", "error");
  try {
    // A Game misusing the reserved id: registering the layers conflicts (TAE4013).
    game.style.registry.registerLayer("colorVision.deuteranopia", { outline: { widthPx: 9 } });
    store.update({ accessibility: { colorVision: "deuteranopia" } });
    await store.settled();
    assertEquals(game.ui.theme.colorVision, "off", "UI and world stay on the applied mode");
    const ids = game.style.layers().map((layer) => layer.id);
    assertEquals(ids.filter((id) => id.startsWith("colorVision.")), []);
  } finally {
    setLogLevel("engine", "info");
  }
});

Deno.test("game speed sets time.assistScale offline only; joining a Room resets it to 1", () => {
  using test = harness();
  const { game, store, room } = test;
  test.frame(); // the Game is linked: the applier watches the Room
  store.update({ accessibility: { gameSpeed: 0.5 } });
  assertEquals(game.time.assistScale, 0.5);
  room.set("connecting");
  assertEquals(game.time.assistScale, 1, "in a Room every Player shares one clock (I3)");
  store.update({ accessibility: { gameSpeed: 0.7 } });
  assertEquals(game.time.assistScale, 1);
  assertEquals(store.value.accessibility.gameSpeed, 0.7, "the choice is kept");
  room.set("offline");
  assertEquals(game.time.assistScale, 0.7);
});

Deno.test("aim assist, dynamic resolution, frame rate cap and the Touch Layout reach their targets", () => {
  using test = harness();
  const { store, linkedGame, dynamicResolution, touch } = test;
  assertEquals(dynamicResolution.enabled, true, "attach applied the default (on)");
  store.update({
    accessibility: { aimAssist: true },
    graphics: { dynamicResolution: false, frameRateCap: "30" },
    input: { touchLayout: { ...DEFAULT_SETTINGS.input.touchLayout, mirrored: true } },
  });
  assertEquals(linkedGame.targetAssist.alwaysOn, true);
  assertEquals(dynamicResolution.enabled, false);
  assertEquals(linkedGame.frameRate.cap, "30");
  assertEquals(touch[touch.length - 1].mirrored, true);
});

Deno.test("fields that need the Game handle wait for createGame's link and apply on the next Frame", () => {
  using test = harness({ linked: false });
  const { store, linked, linkedGame, game } = test;
  store.update({ accessibility: { aimAssist: true }, graphics: { frameRateCap: "60" } });
  assertEquals(linkedGame.targetAssist.alwaysOn, false, "not linked yet");
  test.frame();
  assertEquals(linkedGame.targetAssist.alwaysOn, false);
  linked.game = linkedGame;
  test.frame();
  assertEquals(linkedGame.targetAssist.alwaysOn, true);
  assertEquals(linkedGame.frameRate.cap, "60");
  // The real Game: createGame's own attach applied aim assist to game.targetAssist.
  assertEquals(game.targetAssist.alwaysOn, false);
});

Deno.test("createGame wires aim assist and Jump Assist to the real Game", () => {
  const game = createGame({ headless: true, settings: { storage: "memory" } });
  try {
    game.settings.update({ accessibility: { aimAssist: true, jumpAssist: true, gameSpeed: 0.6 } });
    assertEquals(game.targetAssist.alwaysOn, true);
    assertEquals(game.physics.assists, JUMP_ASSIST);
    assertEquals(game.time.assistScale, 0.6);
  } finally {
    game.stop();
  }
});
