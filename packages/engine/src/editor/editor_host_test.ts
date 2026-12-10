/**
 * The Editor Host (M08 §3.4): Editor Extensions load once with broken loaders skipped, the host
 * carries the Game's parts, and `loadEditState` requests the document with the Level Script off
 * and holds Ticks ("editor") until the engine releases the hold.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { LevelDocument } from "@toyart/world";
import type { BrowserGame } from "../game.ts";
import type { EditorExtensionLike } from "../project.ts";
import { createOpenWorldFacade } from "../open_world/open_world_facade.ts";
import { createEditorHost, EDITOR_HOLD_REASON, loadEditorExtensions } from "./editor_host.ts";

const extension: EditorExtensionLike = { kind: "editorExtension", name: "doors" };

Deno.test("loadEditorExtensions: each loader once, in order; broken ones are logged and skipped", async () => {
  let calls = 0;
  const logs = captureLogs();
  let loaded: EditorExtensionLike[];
  try {
    loaded = await loadEditorExtensions([
      () => {
        calls++;
        return Promise.resolve({ default: extension });
      },
      () => Promise.reject(new Error("syntax error")),
      () => Promise.resolve({ default: { kind: "other", name: "x" } as never }),
    ]);
    assertEquals(logs.records.map((record) => record.level), ["error", "warn"]);
  } finally {
    logs.dispose();
  }
  assertEquals([loaded, calls], [[extension], 1]);
  assertEquals(await loadEditorExtensions(undefined), []);
});

/** A fake browser Game: enough for the host (time holds, the level Resource, step). */
function fakeGame() {
  const holds: string[] = [];
  const requests: { document: unknown; options: unknown }[] = [];
  const steps: (number | undefined)[] = [];
  const game = {
    world: {
      resource: (name: string) => {
        if (name !== "level") throw new Error(name);
        return {
          request: (document: unknown, options: unknown) => requests.push({ document, options }),
        };
      },
    },
    registry: { resources: () => [{ name: "physics" }] },
    time: {
      hold(reason: string) {
        holds.push(reason);
        return () => holds.splice(holds.indexOf(reason), 1);
      },
    },
    physics: "physics",
    net: null,
    step: (ticks?: number) => steps.push(ticks),
  };
  return { game: game as unknown as BrowserGame, holds, requests, steps };
}

Deno.test("loadEditState requests the document without its Level Script and holds Ticks", async () => {
  const fake = fakeGame();
  const container = {} as HTMLElement;
  const handle = await createEditorHost({
    game: fake.game,
    container,
    project: {
      name: "sandbox",
      projectUrl: "file:///sandbox/toyart.project.ts",
      editor: { extensions: [() => Promise.resolve({ default: extension })] },
    },
    hot: null,
    devBuild: true,
  });
  const { host } = handle;
  assertEquals([host.projectId, host.container, host.physics, host.devBuild], [
    "sandbox",
    container,
    "physics",
    true,
  ]);
  assertEquals(host.extensions, [extension]);

  const document = { type: "level", id: "level.hello" } as unknown as LevelDocument;
  host.loadEditState(document);
  host.loadEditState(document); // loading another Level keeps the one hold
  assertEquals(fake.holds, [EDITOR_HOLD_REASON]);
  assertEquals(fake.requests.length, 2);
  assertEquals(fake.requests[0], { document, options: { script: false, spawnEditorOnly: true } });
  assertEquals(handle.holding, true);

  handle.releaseEditHold();
  assertEquals([fake.holds, handle.holding], [[], false]);
  host.step(3);
  assertEquals(fake.steps, [3]);
  assertEquals(typeof host.onHotReplace(() => {}), "function", "no-op without a dev server");
});

Deno.test("criticalPreview forwards the setting to game.critical.preview (M12 §14)", async () => {
  const fake = fakeGame();
  const previews: unknown[] = [];
  Object.assign(fake.game, {
    critical: {
      preview(setting: unknown) {
        previews.push(setting);
        return Promise.resolve({ ok: true, code: "", revision: previews.length });
      },
    },
  });
  const { host } = await createEditorHost({
    game: fake.game,
    container: {} as HTMLElement,
    project: undefined,
    hot: null,
    devBuild: true,
  });
  const setting = { name: "yard.sample", seed: 7, overrides: { "ground.amplitude": 3 } };
  assertEquals(await host.criticalPreview(setting), { ok: true, code: "", revision: 1 });
  assertEquals(await host.criticalPreview(null), { ok: true, code: "", revision: 2 });
  assertEquals(previews, [setting, null]);
});

Deno.test("host.openWorld wraps game.openWorld (M13 §16.2): inactive outside an Open World", async () => {
  const fake = fakeGame();
  Object.assign(fake.game, {
    openWorld: createOpenWorldFacade({} as never),
    room: { worldId: null },
    actions: { localize: () => "" },
  });
  const { host } = await createEditorHost({
    game: fake.game,
    container: {} as HTMLElement,
    project: undefined,
    hot: null,
    devBuild: true,
  });
  assertEquals([host.openWorld.active, host.openWorld.worldId], [false, ""]);
  assertEquals(host.openWorld.chunks(), []);
});

Deno.test("M22: the host carries the engine tool panels, the status source and the thumbnail cache", async () => {
  const fake = fakeGame();
  Object.assign(fake.game, {
    renderer: { quality: "medium", stats: { fps: 30 } },
    room: { status: "offline", realtime: null },
    work: { list: () => [] },
  });
  const panel = {
    name: "console",
    title: "Console",
    icon: "terminal",
    hotkey: "Backquote",
  } as const;
  const withPanels = await createEditorHost({
    game: fake.game,
    container: {} as HTMLElement,
    project: undefined,
    hot: null,
    devBuild: true,
    toolPanels: [{ ...panel, mount: () => ({ dispose() {} }) }],
  });
  assertEquals(withPanels.host.toolPanels.map((tool) => tool.name), ["console"]);
  assertEquals(withPanels.host.status.quality(), "medium");
  assertEquals(withPanels.host.status.connection(), { state: "offline" });
  assertEquals(typeof withPanels.host.thumbnailCache.get, "function");
  const production = await createEditorHost({
    game: fake.game,
    container: {} as HTMLElement,
    project: undefined,
    hot: null,
    devBuild: false,
  });
  assertEquals(production.host.toolPanels, [], "no tool panels without the dev panels");
});
