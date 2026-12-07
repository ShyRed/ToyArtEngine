/**
 * The connection Screens (UI-17, M09 §11.4): the status → Screen model and the controller that
 * pushes and closes them (a fake Screen stack and room; the DOM part runs in `rooms.e2e.ts`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { ScreenDefinition } from "@toyart/ui";
import { ENGINE_STRING_TABLES } from "../../../ui/src/localization/engine_strings.ts";
import { createTestUi } from "../../../ui/src/testing/ui_test_kit.ts";
import { ENGINE_VERSION } from "../engine_version.g.ts";
import type { ConnectionState } from "./game_room.ts";
import {
  CONNECTING_SCREEN_DELAY_MS,
  type ConnectionScreenClock,
  connectionScreenKind,
  type ConnectionScreensRoom,
  engineVersionsOf,
  installConnectionScreens,
} from "./connection_screens.ts";
import { ENGINE_CONNECTION_SCREENS } from "./connection_screen_views.ts";
import type { ConnectionScreenProps } from "./realtime_options.ts";

const CONNECTED: ConnectionState = {
  status: "connected",
  everWelcomed: true,
  roomFull: false,
  lastErrorCode: null,
  kickedReason: "",
  attempt: 0,
  nextAttemptInMs: null,
  levelChanging: false,
  serverEngineVersion: null,
};

Deno.test("connectionScreenKind maps each condition of §11.4 to its Screen", () => {
  assertEquals(connectionScreenKind(CONNECTED, 0), null);
  assertEquals(connectionScreenKind({ ...CONNECTED, status: "offline" }, 0), null);
  const first = { ...CONNECTED, status: "connecting" as const, everWelcomed: false };
  assertEquals(connectionScreenKind(first, CONNECTING_SCREEN_DELAY_MS - 1), null);
  assertEquals(connectionScreenKind(first, CONNECTING_SCREEN_DELAY_MS), "connecting");
  assertEquals(
    connectionScreenKind({ ...CONNECTED, status: "reconnecting" }, 0),
    "reconnecting",
  );
  // A first connection that fails never shows "reconnecting" (the engine goes offline instead).
  assertEquals(
    connectionScreenKind({ ...CONNECTED, status: "reconnecting", everWelcomed: false }, 0),
    null,
  );
  assertEquals(connectionScreenKind({ ...CONNECTED, roomFull: true }, 0), "roomFull");
  assertEquals(
    connectionScreenKind({ ...CONNECTED, status: "closed", lastErrorCode: "TAE8102" }, 0),
    "versionMismatch",
  );
  // M17 §4.4: another engine release shows the same Screen.
  assertEquals(
    connectionScreenKind({ ...CONNECTED, status: "closed", lastErrorCode: "TAE8123" }, 0),
    "versionMismatch",
  );
  assertEquals(
    connectionScreenKind({
      ...CONNECTED,
      status: "closed",
      lastErrorCode: "TAE8106",
      kickedReason: "replaced",
    }, 0),
    "kicked",
  );
  assertEquals(connectionScreenKind({ ...CONNECTED, status: "closed" }, 0), null);
  // M10 §13.4: a Level change waits for the others; a drop during it shows "reconnecting".
  assertEquals(
    connectionScreenKind({ ...CONNECTED, levelChanging: true }, 0),
    "waitingForPlayers",
  );
  assertEquals(
    connectionScreenKind({ ...CONNECTED, status: "reconnecting", levelChanging: true }, 0),
    "reconnecting",
  );
});

Deno.test("the engine Screens are named engine.net.<kind>, modal, never hold Ticks", () => {
  for (const [kind, screen] of Object.entries(ENGINE_CONNECTION_SCREENS)) {
    assertEquals(screen.name, `engine.net.${kind}`);
    assertEquals(screen.modal, true);
    assertEquals(screen.holdTicks, false);
  }
});

/** A fake room whose state the test sets, and a fake Screen stack that records pushes. */
function rig(state: ConnectionState) {
  let current = state;
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const room: ConnectionScreensRoom = {
    get status() {
      return current.status;
    },
    info: null,
    get attempt() {
      return current.attempt;
    },
    get nextAttemptInMs() {
      return current.nextAttemptInMs;
    },
    connectionState: () => current,
    onChange(listener) {
      const wrapped = () => listener(room as never);
      listeners.add(wrapped);
      return () => listeners.delete(wrapped);
    },
    reconnect: () => calls.push("reconnect"),
    retryJoin: () => calls.push("retryJoin"),
    newRoom: () => calls.push("newRoom"),
  };
  const open: { name: string; props: ConnectionScreenProps }[] = [];
  const screens = {
    push(definition: ScreenDefinition<ConnectionScreenProps>, props: ConnectionScreenProps) {
      const entry = { name: definition.name, props };
      open.push(entry);
      return {
        name: definition.name,
        closed: Promise.resolve(undefined),
        close: () => {
          const index = open.indexOf(entry);
          if (index >= 0) open.splice(index, 1);
        },
      };
    },
  };
  let time = 0;
  const timers: { at: number; callback: () => void }[] = [];
  const clock: ConnectionScreenClock = {
    now: () => time,
    setTimeout(callback, ms) {
      const timer = { at: time + ms, callback };
      timers.push(timer);
      return timer;
    },
    clearTimeout(handle) {
      timers.splice(timers.indexOf(handle as (typeof timers)[number]), 1);
    },
  };
  return {
    room,
    calls,
    open,
    ui: { screens } as unknown as Parameters<typeof installConnectionScreens>[0],
    clock,
    set(next: Partial<ConnectionState>) {
      current = { ...current, ...next };
      for (const listener of [...listeners]) listener();
    },
    async advance(ms: number) {
      time += ms;
      for (const timer of timers.filter((candidate) => candidate.at <= time)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.callback();
      }
      await Promise.resolve();
    },
  };
}

const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

Deno.test("the controller shows connecting after 750 ms, reconnecting on a drop, and closes them", async () => {
  const fake = rig({ ...CONNECTED, status: "connecting", everWelcomed: false });
  const controller = installConnectionScreens(fake.ui, fake.room, undefined, {
    clock: fake.clock,
    loadScreens: () => Promise.resolve(ENGINE_CONNECTION_SCREENS),
  });
  await settle();
  assertEquals(fake.open, []);
  await fake.advance(CONNECTING_SCREEN_DELAY_MS);
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.connecting"]);
  fake.set({ status: "connected", everWelcomed: true });
  await settle();
  assertEquals(fake.open, []);
  fake.set({ status: "reconnecting", attempt: 2, nextAttemptInMs: 1500 });
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.reconnecting"]);
  const props = fake.open[0].props;
  assertEquals(props.room.attempt, 2);
  assertEquals(props.room.nextAttemptInMs, 1500);
  props.actions.retryNow();
  assertEquals(fake.calls, ["reconnect"]);
  fake.set({ status: "connected" });
  await settle();
  assertEquals(controller.current, null);
  assertEquals(fake.open, []);
  controller.dispose();
});

Deno.test("roomFull, versionMismatch and kicked carry their actions; a Game Screen replaces one", async () => {
  const replacement: ScreenDefinition<ConnectionScreenProps> = {
    name: "game.full",
    doc: "The Game's own Room-full Screen.",
    mount() {},
  };
  const reloads: string[] = [];
  const fake = rig(CONNECTED);
  const controller = installConnectionScreens(fake.ui, fake.room, { roomFull: replacement }, {
    clock: fake.clock,
    reload: () => reloads.push("reload"),
    loadScreens: () => Promise.resolve(ENGINE_CONNECTION_SCREENS),
  });
  fake.set({ roomFull: true });
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["game.full"]);
  fake.open[0].props.actions.tryAgain();
  fake.open[0].props.actions.newRoom();
  assertEquals(fake.calls, ["retryJoin", "newRoom"]);
  fake.set({ roomFull: false, status: "closed", lastErrorCode: "TAE8102" });
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.versionMismatch"]);
  fake.open[0].props.actions.reload();
  assertEquals(reloads, ["reload"]);
  fake.set({ lastErrorCode: "TAE8106", kickedReason: "replaced" });
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.kicked"]);
  assertEquals(fake.open[0].props.reason, "replaced");
  controller.dispose();
  assert(fake.open.length === 0, "dispose closes the open Screen");
});

Deno.test("the engine Screens load once the Room leaves offline; a Screen due before that waits", async () => {
  const fake = rig({ ...CONNECTED, status: "offline" });
  let loads = 0;
  let resolve: (screens: typeof ENGINE_CONNECTION_SCREENS) => void = () => {};
  const loaded = new Promise<typeof ENGINE_CONNECTION_SCREENS>((done) => (resolve = done));
  const controller = installConnectionScreens(fake.ui, fake.room, undefined, {
    clock: fake.clock,
    loadScreens: () => {
      loads += 1;
      return loaded;
    },
  });
  await settle();
  assertEquals(loads, 0, "offline loads nothing");
  fake.set({ status: "closed", lastErrorCode: "TAE8102" });
  await settle();
  assertEquals([loads, fake.open.length], [1, 0]);
  resolve(ENGINE_CONNECTION_SCREENS);
  await loaded;
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.versionMismatch"]);
  fake.set({ status: "offline", lastErrorCode: null });
  await settle();
  assertEquals([loads, fake.open.length], [1, 0]);
  controller.dispose();
});

Deno.test("a failed load of the engine Screens is tried again for the next due Screen", async () => {
  const logs = captureLogs();
  try {
    const fake = rig({ ...CONNECTED, status: "offline" });
    let loads = 0;
    const controller = installConnectionScreens(fake.ui, fake.room, undefined, {
      clock: fake.clock,
      loadScreens: () => {
        loads += 1;
        return loads === 1
          ? Promise.reject(new Error("chunk fetch failed"))
          : Promise.resolve(ENGINE_CONNECTION_SCREENS);
      },
    });
    fake.set({ status: "closed", lastErrorCode: "TAE8102" });
    for (let i = 0; i < 5; i++) await settle();
    assertEquals([loads, fake.open.length], [1, 0], "the first load failed");
    assert(logs.records.some((record) => record.message.includes("did not load")));
    fake.set({ status: "closed", lastErrorCode: "TAE8106" });
    for (let i = 0; i < 5; i++) await settle();
    assertEquals(loads, 2, "loaded again");
    assertEquals(fake.open.map((entry) => entry.name), ["engine.net.kicked"]);
    controller.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("TAE8123 shows versionMismatch with both engine versions; TAE8102 has none", async () => {
  const fake = rig(CONNECTED);
  const reloads: string[] = [];
  const controller = installConnectionScreens(fake.ui, fake.room, undefined, {
    clock: fake.clock,
    reload: () => reloads.push("reload"),
    loadScreens: () => Promise.resolve(ENGINE_CONNECTION_SCREENS),
  });
  await settle(); // the engine Screens load
  fake.set({ status: "closed", lastErrorCode: "TAE8123", serverEngineVersion: "0.2.0" });
  await settle();
  assertEquals(fake.open.map((entry) => entry.name), ["engine.net.versionMismatch"]);
  assertEquals(fake.open[0].props.engineVersions, { client: ENGINE_VERSION, server: "0.2.0" });
  fake.open[0].props.actions.reload();
  assertEquals(reloads, ["reload"]);
  controller.dispose();

  assertEquals(
    engineVersionsOf({ ...CONNECTED, lastErrorCode: "TAE8102", serverEngineVersion: "0.2.0" }),
    null,
  );
  assertEquals(engineVersionsOf({ ...CONNECTED, serverEngineVersion: "0.2.0" }), null);
});

/** Props of the engine `versionMismatch` Screen with these engine versions. */
function versionMismatchProps(
  engineVersions: ConnectionScreenProps["engineVersions"],
): ConnectionScreenProps {
  return {
    kind: "versionMismatch",
    room: { status: "closed", info: null, attempt: 0, nextAttemptInMs: null },
    reason: "",
    engineVersions,
    actions: { retryNow() {}, tryAgain() {}, newRoom() {}, reload() {}, reconnect() {} },
  };
}

Deno.test("the engine versionMismatch Screen shows the versions line under the title", () => {
  const { game, ui, document } = createTestUi();
  try {
    const handle = ui.screens.push(
      ENGINE_CONNECTION_SCREENS.versionMismatch,
      versionMismatchProps({ client: "0.1.0", server: "0.2.0" }),
    );
    game.step(0);
    const root = document!.querySelectorAll(".toy-dialog")[0];
    const title = root.querySelectorAll("[data-toy-screen-title]")[0];
    assertEquals(title.textContent, "This Game was updated. Reload to continue.");
    assertEquals(
      root.querySelectorAll("p")[0].textContent,
      "Your version: 0.1.0 · Server: 0.2.0",
    );
    assertEquals(root.querySelectorAll("[data-toy-action=reload]")[0].textContent, "Reload");
    handle.close();
    game.step(0);

    ui.screens.push(ENGINE_CONNECTION_SCREENS.versionMismatch, versionMismatchProps(null));
    game.step(0);
    const plain = document!.querySelectorAll(".toy-dialog")[0];
    assertEquals(plain.querySelectorAll("p").length, 0, "TAE8102: no versions line");
  } finally {
    game.stop();
  }
});

Deno.test("every engine String Table has the versions line with both arguments", () => {
  for (const table of ENGINE_STRING_TABLES) {
    const text = table.strings["engine.net.versionMismatch.versions"] ?? "";
    assert(text.includes("{client}") && text.includes("{server}"), table.id);
  }
});
