/**
 * Test support for the editor tests (not shipped API, not exported): a started headless Game and
 * an {@link EditorHost} over it with a renderer and UI that have no DOM (Deno tests have none).
 *
 * @module
 */

import { createGame, type HeadlessGame } from "@toyart/engine";
import type { EditorHost } from "./host.ts";
import type { LevelDocument } from "@toyart/world";
import type { Plugin } from "@toyart/core";

/** A started headless Game (with extra Plugins); stop it in `finally`. */
export async function headlessGame(plugins: readonly Plugin[] = []): Promise<HeadlessGame> {
  const game = createGame({ headless: true, plugins });
  await game.start();
  return game;
}

/** A status source with fixed values (M22 §8.2). */
export const TEST_STATUS: EditorHost["status"] = {
  fps: () => 60,
  quality: () => "high",
  connection: () => ({ state: "offline" }),
  jobs: () => [],
};

/** What tests may replace in the host. */
export type HostOverrides = Partial<Omit<EditorHost, "world" | "registry" | "time">>;

/** An Editor Host over a headless Game: no canvas, no Overlay, physics `syncNow` counted. */
export function testHost(
  game: HeadlessGame,
  overrides: HostOverrides = {},
): EditorHost & { readonly syncs: { count: number }; readonly loaded: LevelDocument[] } {
  const syncs = { count: 0 };
  const loaded: LevelDocument[] = [];
  const host: EditorHost = {
    world: game.world,
    registry: game.registry,
    time: game.time,
    input: game.input as unknown as EditorHost["input"],
    ui: { layer: () => null, toasts: { show: () => undefined } },
    style: game.style,
    assets: game.assets,
    renderer: { backend: "none", canvas: null } as unknown as EditorHost["renderer"],
    physics: {
      debugView: false,
      layerNames: [],
      syncNow: () => {
        syncs.count++;
      },
    },
    net: null,
    log: game.log,
    projectId: null,
    container: null as unknown as HTMLElement,
    step: (ticks) => game.step(ticks),
    loadEditState: (document) => {
      loaded.push(document);
    },
    extensions: [],
    onHotReplace: () => () => {},
    devBuild: true,
    toolPanels: [],
    status: TEST_STATUS,
    ...overrides,
  };
  return Object.assign(host, { syncs, loaded });
}
