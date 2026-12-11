/**
 * The headless UI test kit (M05 contract §3.4, §18.8, §20.2): a headless Game with the fake
 * document (so the Overlay is attached and Screens, focus groups and localization behave as in the
 * browser) and `advanceFrames` for time-based UI, which `step` cannot drive (its Frames have
 * `realDelta` 0).
 *
 * Tests only (not exported from mod.ts); import it by relative path.
 *
 * @module
 */

import { captureLogs, type Plugin } from "@toyart/core";
import { createGame, type HeadlessGame, type InputOptions } from "@toyart/engine";
import type { UiOptions } from "../ui_plugin.ts";
import {
  createUiRuntime,
  type UiRuntime,
  type UiRuntimeInternal,
  uiRuntimeInternal,
} from "../ui_runtime.ts";
import { resolveUiInput } from "../ui_input.ts";
import { FakeUiDocument, type FakeUiElement } from "./fake_dom.ts";

/** Options of createTestUi. */
export interface TestUiOptions {
  /** Game Plugins (Components, Resources, Systems the selectors read). */
  readonly plugins?: readonly Plugin[];
  /** ui options besides the document (strings, locale, loadingScreen, ...). */
  readonly ui?: Omit<UiOptions, "document">;
  readonly input?: InputOptions;
  /** Default: a fresh FakeUiDocument. Pass null for a headless Game without a document. */
  readonly document?: FakeUiDocument | null;
}

/** A headless Game, its ui runtime and its fake document. */
export interface TestUi {
  readonly game: HeadlessGame;
  readonly ui: UiRuntime;
  /** Null when created with `document: null`. */
  readonly document: FakeUiDocument | null;
}

/** Creates a headless Game with the ui Plugin on a fake document (call `game.stop()` at the end). */
export function createTestUi(options: TestUiOptions = {}): TestUi {
  const document = options.document === undefined ? new FakeUiDocument() : options.document;
  const game = createGame({
    headless: true,
    plugins: options.plugins,
    input: options.input,
    ui: document === null ? options.ui : { ...options.ui, document },
  });
  return { game, ui: game.ui, document };
}

/**
 * Waits for the runtime's on-demand modules (M22 §2.3: the German engine table, the Pseudo-locale,
 * area style sheets, the loading view, toasts), i.e. the Work Queue `ui-modules`.
 */
export function uiModulesLoaded(ui: UiRuntime): Promise<void> {
  return uiRuntimeInternal(ui).modulesQueue.whenIdle();
}

/** Runs `frames` real-time Frames of `secondsPerFrame` each (default 1/60 s) through game.advance. */
export function advanceFrames(game: HeadlessGame, frames: number, secondsPerFrame = 1 / 60): void {
  for (let i = 0; i < frames; i++) game.advance(secondsPerFrame);
}

/**
 * A second ui runtime on `game`'s World with `document`, not yet attached (the Game's Systems do
 * not flush it: call `internal.flushFrame()`). For tests of what happens before `attachOverlay`.
 */
export function createDetachedUi(
  game: HeadlessGame,
  document: FakeUiDocument,
  options: Omit<UiOptions, "document"> = {},
): { readonly ui: UiRuntime; readonly internal: UiRuntimeInternal; readonly root: FakeUiElement } {
  const world = game.world;
  const ui = createUiRuntime({
    world,
    input: resolveUiInput(world),
    style: world.resource("style"),
    assets: world.resource("assets"),
    document,
    options: { ...options, document },
  });
  const root = document.createElement("div");
  root.setAttribute("data-toyart-overlay", "");
  document.body.append(root);
  return { ui, internal: uiRuntimeInternal(ui), root };
}

/** Runs `run` with logs captured (quiet console) and returns the records with an error code. */
export function captureCodes(run: () => void): { code: string; message: string }[] {
  const capture = captureLogs();
  try {
    run();
  } finally {
    capture.dispose();
  }
  return capture.records.flatMap((record) =>
    record.code === undefined ? [] : [{ code: record.code, message: record.message }]
  );
}
