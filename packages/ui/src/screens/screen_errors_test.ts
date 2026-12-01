/**
 * Error cases of the Screen Stack (UI-11, M05 contract §11.2, §17): TAE9406 for a throwing mount,
 * TAE9402 for a bad name, TAE3010 for an unknown context, TAE9407 for an empty focus group (once),
 * and TAE9408 for Screen changes and dialogs inside Tick phases.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, definePlugin, defineSystem, isToyArtError } from "@toyart/core";
import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi, screenRoot } from "./screen_test_support.ts";

const options = defineScreen({
  name: "options",
  doc: "Test options menu.",
  mount: (host) => void buttonList(host, ["back"]),
});

const pause = defineScreen({
  name: "pause",
  doc: "Test pause menu.",
  mount: (host) => void buttonList(host, ["resume"]),
});

Deno.test("TAE9406: a throwing mount is logged, removed, its context and hold released", async () => {
  const test = createScreenTestUi();
  const logs = captureLogs();
  try {
    const broken = defineScreen({
      name: "broken",
      doc: "Throws.",
      holdTicks: true,
      mount() {
        throw new Error("boom");
      },
    });
    const handle = test.ui.screens.push(broken);
    assertEquals(test.ui.screens.names, []);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
    assertEquals(test.game.world.resource("time").holds, []);
    assertEquals(screenRoot(test.document, "broken"), null);
    assertEquals(test.document.querySelectorAll(".toy-backdrop").length, 0);
    assert(logs.records.some((record) => record.code === "TAE9406"));
    assertEquals(await handle.closed, undefined);
  } finally {
    logs.dispose();
    test.game.stop();
  }
});

Deno.test("TAE9402 for a bad name and TAE3010 for an unknown context leave the stack unchanged", () => {
  const test = createScreenTestUi();
  try {
    assertThrows(
      () => test.ui.screens.push({ name: "Bad Name", doc: "", mount() {} }),
      Error,
      "TAE9402",
    );
    assertThrows(
      () => defineScreen({ name: "game.net.full", doc: "", mount() {} }),
      Error,
      "TAE9402",
    );
    // M09 §11.4: only the engine's namespace has a second dot (engine.net.<kind>).
    defineScreen({ name: "engine.net.connecting", doc: "", mount() {} });
    const unknown = defineScreen({ name: "lost", doc: "", context: "nowhere", mount() {} });
    assertThrows(() => test.ui.screens.push(unknown));
    assertEquals(test.ui.screens.names, []);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9407: an empty focus group is logged once", () => {
  const test = createScreenTestUi();
  const logs = captureLogs();
  try {
    const empty = defineScreen({ name: "empty", doc: "Nothing focusable.", mount() {} });
    test.ui.screens.push(empty);
    test.game.step(3);
    assertEquals(logs.records.filter((record) => record.code === "TAE9407").length, 1);
  } finally {
    logs.dispose();
    test.game.stop();
  }
});

Deno.test("TAE9408: Screen changes and dialogs throw inside Tick phases", () => {
  const codes: string[] = [];
  let run: ((ui: ReturnType<typeof createScreenTestUi>["ui"]) => unknown) | null = null;
  const plugin = definePlugin({
    name: "tickScreens",
    systems: {
      change: defineSystem({
        phase: "tick",
        run(world) {
          if (run === null) return;
          try {
            run(world.resource("ui"));
          } catch (error) {
            codes.push(isToyArtError(error) ? error.code : String(error));
          }
        },
      }),
    },
  });
  const test = createScreenTestUi({ plugins: [plugin] });
  try {
    const handle = test.ui.screens.push(options);
    const attempts: ((ui: typeof test.ui) => unknown)[] = [
      (ui) => ui.screens.push(pause),
      (ui) => ui.screens.pop(),
      (ui) => ui.screens.replace(pause, undefined),
      (ui) => ui.screens.clear(),
      () => handle.close(),
      (ui) => ui.dialog({ actions: [{ id: "ok", label: "OK" }] }),
      (ui) => ui.confirm({ title: "Sure?" }),
    ];
    for (const attempt of attempts) {
      run = attempt;
      test.game.step(1);
    }
    run = null;
    assertEquals(codes, attempts.map(() => "TAE9408"));
    assertEquals(test.ui.screens.names, ["options"], "nothing changed");
  } finally {
    test.game.stop();
  }
});
