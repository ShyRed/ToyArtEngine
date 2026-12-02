/**
 * `game.editor` (M08 §3.3): loading on the first open, modes, toggle (F1), close, onChange, the
 * errors of an unavailable editor (TAE9002, logged once), retry after a failed load, dispose, the
 * automation test state, and the F1 DOM listener. Driven by a fake editor module: no browser.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, getLogger, isToyArtError } from "@toyart/core";
import { createEditorControl, type EditorMode } from "./editor_control.ts";
import { ignoresEditorKey, installEditorKey } from "./editor_key.ts";
import type {
  EditorModuleLike,
  EditorSessionLike,
  EditorTestState,
  SignalLike,
} from "./editor_loader.ts";
import type { EditorGate } from "./editor_policy.ts";

/** A minimal signal: value plus subscribe (called at once and on every change). */
function signal<T>(initial: T): SignalLike<T> & { set(value: T): void } {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get value() {
      return value;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(value);
      return () => listeners.delete(listener);
    },
    set(next) {
      value = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/** A fake session that enters Edit Mode on enter() and starts a Test Run on leave(). */
function fakeSession(hooks?: EditorSessionLike["testHooks"]) {
  const mode = signal<"edit" | "testRun">("testRun");
  const calls: string[] = [];
  const session: EditorSessionLike = {
    mode,
    enter() {
      calls.push("enter");
      mode.set("edit");
      return Promise.resolve();
    },
    leave() {
      calls.push("leave");
      mode.set("testRun");
    },
    dispose() {
      calls.push("dispose");
    },
    ...(hooks === undefined ? {} : { testHooks: hooks }),
  };
  return { session, mode, calls };
}

/** A fake module counting loads and startEditor calls. */
function fakeEditor(session: EditorSessionLike) {
  const counts = { load: 0, start: 0, host: 0 };
  const module: EditorModuleLike<string> = {
    startEditor(host) {
      assertEquals(host, "host");
      counts.start++;
      return session;
    },
  };
  return {
    counts,
    load: () => {
      counts.load++;
      return Promise.resolve(module);
    },
    createHost: () => {
      counts.host++;
      return Promise.resolve("host");
    },
  };
}

const available: EditorGate = { available: true, needsRole: false };
const log = getLogger("editorControlTest");

Deno.test("open() loads the editor once, starts the session and enters Edit Mode", async () => {
  const { session, calls } = fakeSession();
  const editor = fakeEditor(session);
  const control = createEditorControl({ gate: available, roles: () => null, log, ...editor });
  assertEquals([control.available, control.mode, control.loaded], [true, "play", false]);
  await Promise.all([control.open(), control.open()]);
  assertEquals(editor.counts, { load: 1, start: 1, host: 1 });
  assertEquals([control.mode, control.loaded], ["edit", true]);
  assertEquals(calls, ["enter"]);
  await control.open(); // already in Edit Mode: no-op
  assertEquals(calls, ["enter"]);
});

Deno.test("toggle: F1 opens, F1 in Edit Mode starts a Test Run, F1 again re-enters", async () => {
  const { session, calls } = fakeSession();
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    ...fakeEditor(session),
  });
  const modes: EditorMode[] = [];
  control.onChange((mode) => modes.push(mode));
  await control.toggle();
  assertEquals(control.mode, "edit");
  await control.toggle();
  assertEquals(control.mode, "play", "a Test Run counts as play");
  await control.toggle();
  assertEquals(control.mode, "edit");
  assertEquals(calls, ["enter", "leave", "enter"]);
  assertEquals(modes, ["edit", "play", "edit"]);
});

Deno.test("close() starts a Test Run in Edit Mode and is a no-op in Play Mode", async () => {
  const { session, calls } = fakeSession();
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    ...fakeEditor(session),
  });
  control.close();
  assertEquals(calls, []);
  await control.open();
  control.close();
  assertEquals([control.mode, calls], ["play", ["enter", "leave"]]);
  control.close();
  assertEquals(calls, ["enter", "leave"]);
});

Deno.test("an unavailable editor rejects with TAE9002, logged once, and loads nothing", async () => {
  const { session } = fakeSession();
  const editor = fakeEditor(session);
  const control = createEditorControl({
    gate: { available: false, blocked: "disabled" },
    roles: () => null,
    log,
    ...editor,
  });
  const logs = captureLogs();
  try {
    const error = await assertRejects(() => control.open());
    assert(isToyArtError(error, "TAE9002"));
    assert(isToyArtError(await assertRejects(() => control.toggle()), "TAE9002"));
    assertEquals(logs.records.filter((record) => record.code === "TAE9002").length, 2);
  } finally {
    logs.dispose();
  }
  assertEquals([control.available, control.mode, editor.counts.load], [false, "play", 0]);
});

Deno.test("'ship' in production without the role rejects with TAE9601 before loading", async () => {
  const { session } = fakeSession();
  const editor = fakeEditor(session);
  let roles: readonly string[] | null = ["player"];
  const control = createEditorControl({
    gate: { available: true, needsRole: true },
    roles: () => roles,
    log,
    ...editor,
  });
  const logs = captureLogs();
  try {
    assert(isToyArtError(await assertRejects(() => control.open()), "TAE9601"));
  } finally {
    logs.dispose();
  }
  assertEquals(editor.counts.load, 0);
  roles = ["player", "editor"];
  await control.open();
  assertEquals(control.mode, "edit");
});

Deno.test("a failed load leaves Play Mode and the next open() tries again", async () => {
  const { session } = fakeSession();
  let fail = true;
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    load: () =>
      fail ? Promise.reject(new Error("chunk failed")) : Promise.resolve({
        startEditor: () => session,
      }),
    createHost: () => Promise.resolve("host"),
  });
  const logs = captureLogs();
  try {
    await assertRejects(() => control.open(), Error, "chunk failed");
    assertEquals(logs.records.filter((record) => record.level === "error").length, 1);
  } finally {
    logs.dispose();
  }
  assertEquals([control.mode, control.loaded], ["play", false]);
  fail = false;
  await control.open();
  assertEquals([control.mode, control.loaded], ["edit", true]);
});

Deno.test("testState: Play Mode defaults before load, the session's hooks after", async () => {
  const state: EditorTestState = {
    mode: "edit",
    testRun: false,
    level: "level.hello",
    selection: ["crate-1"],
    tool: "move",
    dirty: true,
    canUndo: true,
    canRedo: false,
    history: ["Move 1 Entity"],
    problems: { errors: 0, warnings: 1 },
  };
  const { session } = fakeSession({
    state: () => state,
    select: () => {},
    run: () => Promise.resolve(),
    dump: () => ({}),
    kitBrush: () => ({
      kit: null,
      mode: "paint",
      layer: 0,
      plane: "xz",
      lastCells: [],
      hover: null,
    }),
  });
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    ...fakeEditor(session),
  });
  assertEquals(control.testState().mode, "play");
  assertEquals(control.testState().selection, []);
  await control.open();
  assertEquals(control.testState(), state);
});

Deno.test("dispose() disposes the session, returns to play and refuses later opens", async () => {
  const { session, calls } = fakeSession();
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    ...fakeEditor(session),
  });
  await control.open();
  control.dispose();
  assertEquals([control.mode, control.available, calls], ["play", false, ["enter", "dispose"]]);
  const logs = captureLogs();
  try {
    assert(isToyArtError(await assertRejects(() => control.open()), "TAE9002"));
  } finally {
    logs.dispose();
  }
});

/** A fake key event. */
function keyEvent(code: string, target: unknown = null, init: Partial<KeyboardEvent> = {}) {
  let prevented = false;
  return {
    event: {
      code,
      target,
      repeat: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      preventDefault: () => {
        prevented = true;
      },
      ...init,
    } as unknown as Event,
    prevented: () => prevented,
  };
}

Deno.test("F1 toggles through a keydown listener; other keys and text fields are left alone", async () => {
  const listeners = new Map<string, (event: Event) => void>();
  const keyboard = {
    addEventListener: (type: string, listener: (event: Event) => void) =>
      listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const { session } = fakeSession();
  const control = createEditorControl({
    gate: available,
    roles: () => null,
    log,
    ...fakeEditor(session),
  });
  const remove = installEditorKey(control, { keyboard, editorLayer: () => null });
  const press = listeners.get("keydown")!;

  const f1 = keyEvent("F1");
  press(f1.event);
  assert(f1.prevented(), "no browser help page");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(control.mode, "edit");

  const textField = { tagName: "INPUT", type: "text" };
  const typed = keyEvent("F1", textField);
  press(typed.event);
  assertEquals([typed.prevented(), control.mode], [false, "edit"], "a Game text field keeps F1");

  press(keyEvent("KeyA").event);
  press(keyEvent("F1", null, { ctrlKey: true }).event);
  assertEquals(control.mode, "edit");

  press(keyEvent("F1").event);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(control.mode, "play");
  remove();
  assertEquals(listeners.size, 0);
});

Deno.test("F1 inside the editor works in its fields, except the palette's text field", () => {
  const paletteField = {
    tagName: "INPUT",
    type: "text",
    closest: (selector: string) => selector.includes("palette") ? {} : null,
  };
  const inspectorField = { tagName: "INPUT", type: "number", closest: () => null };
  const gameField = { tagName: "TEXTAREA", closest: () => null };
  const button = { tagName: "BUTTON" };
  const editorLayer = {
    contains: (node: never) => node === (paletteField as never) || node === inspectorField,
  };
  assertEquals(ignoresEditorKey(inspectorField, editorLayer), false);
  assertEquals(ignoresEditorKey(paletteField, editorLayer), true);
  assertEquals(ignoresEditorKey(gameField, editorLayer), true);
  assertEquals(ignoresEditorKey(button, editorLayer), false);
  assertEquals(ignoresEditorKey(null, editorLayer), false);
});
