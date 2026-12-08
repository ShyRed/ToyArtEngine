import { assert, assertEquals, assertThrows } from "@std/assert";
import { defineScreen } from "@toyart/ui";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../create_game.ts";
import { createScreensTest, roomInfo } from "./screens_test_kit.ts";
import { closeDefaultScreens, screensContextOf } from "./screen_context.ts";

Deno.test("installDefaultScreens installs settings, pause, touch layout and, with a net client, rooms and account", () => {
  using online = createScreensTest();
  assertEquals(online.screens.names, [
    "engine.menu.pause",
    "engine.menu.settings",
    "engine.menu.rooms",
    "engine.menu.account",
    "engine.menu.touchLayout",
  ]);
  assertEquals(online.game.ui.screens.names, [], "no main menu unless asked");
  using offline = createScreensTest({ net: false, pause: false });
  assertEquals(offline.screens.names, ["engine.menu.settings", "engine.menu.touchLayout"]);
  assertThrows(() => offline.screens.open("engine.menu.rooms"), Error, "not installed");
});

Deno.test("replace takes a Game Screen of the same name and rejects another name (TAE9044)", () => {
  const mine = defineScreen({ name: "engine.menu.settings", doc: "Mine.", mount() {} });
  using test = createScreensTest({ replace: { "engine.menu.settings": mine } });
  test.screens.open("engine.menu.settings");
  test.frame();
  assertEquals(test.root("engine.menu.settings").children.length, 0, "the Game Screen mounted");

  const wrong = defineScreen({ name: "my.settings", doc: "Wrong.", mount() {} });
  const error = assertThrows(() =>
    createScreensTest({ replace: { "engine.menu.settings": wrong } })
  );
  assert(String(error).includes("TAE9044"));
});

Deno.test("the pause Action opens the pause Screen, holding Ticks only offline", () => {
  using test = createScreensTest();
  const pause = () => {
    test.game.input.press("pause", { ticks: 1 });
    test.frame(2);
  };
  pause();
  assertEquals(test.game.ui.screens.names, ["engine.menu.pause"]);
  assert(test.game.time.holds.includes("ui.screen:engine.menu.pause"));
  test.click("engine.menu.pause", '[data-toy-action="resume"]');
  assertEquals(test.game.ui.screens.names, []);

  test.room.setStatus("connected");
  pause();
  assertEquals(test.game.ui.screens.names, ["engine.menu.pause"]);
  assert(!test.game.time.holds.includes("ui.screen:engine.menu.pause"), "a Room never pauses");
});

Deno.test("the open main menu holds Ticks while the Room is offline, following its status", async () => {
  using test = createScreensTest({ mainMenu: true });
  const held = () => test.game.time.holds.includes("ui.screen:engine.menu.main");
  assert(held(), "offline at install");
  test.room.setStatus("connecting");
  assertEquals([test.game.ui.screens.names, held()], [["engine.menu.main"], false]);
  test.room.setStatus("offline"); // the Room fell back offline after install
  assertEquals([test.game.ui.screens.names, held()], [["engine.menu.main"], true]);
  test.game.ui.screens.pop();
  await test.settle();
  assertEquals(held(), false, "released when the menu closes");
});

Deno.test("a pause Screen the trigger opened closes after a join and on dispose", () => {
  const test = createScreensTest();
  const pause = () => {
    test.game.input.press("pause", { ticks: 1 });
    test.frame(2);
  };
  pause();
  assertEquals(test.game.ui.screens.names, ["engine.menu.pause"]);
  closeDefaultScreens(screensContextOf(test.game.world)); // what the Room browser does on a join
  test.frame();
  assertEquals(test.game.ui.screens.names, [], "closed after a join");
  pause();
  assertEquals(test.game.ui.screens.names, ["engine.menu.pause"]);
  test.screens.dispose();
  test.frame();
  assertEquals(test.game.ui.screens.names, [], "closed on dispose");
  assertEquals(test.game.time.holds, []);
  test.game.stop();
});

Deno.test("dispose closes the default Screens and stops the pause trigger", () => {
  const test = createScreensTest({ mainMenu: true });
  assertEquals(test.game.ui.screens.names, ["engine.menu.main"]);
  test.screens.dispose();
  test.frame();
  assertEquals(test.game.ui.screens.names, []);
  test.game.input.press("pause", { ticks: 1 });
  test.frame(2);
  assertEquals(test.game.ui.screens.names, [], "no pause after dispose");
  test.game.stop();
});

Deno.test("main menu: Play closes it and runs onPlay; menu items open their Screens", async () => {
  let played = 0;
  using test = createScreensTest({ mainMenu: { onPlay: () => void played++ } });
  const main = test.root("engine.menu.main");
  assertEquals(
    main.querySelectorAll("[data-toy-action]").map((item) => item.getAttribute("data-toy-action")),
    ["play", "multiplayer", "settings", "account"],
  );
  assert(test.game.time.holds.includes("ui.screen:engine.menu.main"), "holds Ticks offline");
  test.click("engine.menu.main", '[data-toy-action="settings"]');
  assertEquals(test.game.ui.screens.top, "engine.menu.settings");
  test.game.ui.screens.pop();
  test.frame();
  test.click("engine.menu.main", '[data-toy-action="play"]');
  await test.settle();
  assertEquals([test.game.ui.screens.names, played], [[], 1]);
});

Deno.test("main menu: the default Play quick-joins online and a failure shows a toast", async () => {
  using test = createScreensTest({ mainMenu: true });
  test.room.status = "connected";
  test.click("engine.menu.main", '[data-toy-action="play"]');
  await test.settle();
  assertEquals(test.room.calls, ["quickJoin"]);

  test.screens.open("engine.menu.main");
  test.frame();
  test.room.failing = true;
  test.click("engine.menu.main", '[data-toy-action="play"]');
  await test.settle();
  assertEquals(test.toasts(), ["engine.menu.failed"]);
});

Deno.test("main menu: the default Play does nothing offline or without a net client", async () => {
  using test = createScreensTest({ mainMenu: true, net: false });
  test.room.status = "connected";
  test.click("engine.menu.main", '[data-toy-action="play"]');
  await test.settle();
  assertEquals([test.room.calls, test.game.ui.screens.names], [[], []]);
});

Deno.test("pause: Leave Room shows only in a Room and leaves it", async () => {
  using test = createScreensTest();
  const actions = () =>
    test.root("engine.menu.pause").querySelectorAll("[data-toy-action]").map((item) =>
      item.getAttribute("data-toy-action")
    );
  test.screens.open("engine.menu.pause");
  test.frame();
  assertEquals(actions(), ["resume", "settings", "multiplayer", "account"]);
  test.game.ui.screens.pop();
  test.frame();

  test.room.info = roomInfo("r1");
  test.screens.open("engine.menu.pause");
  test.frame();
  assertEquals(actions(), ["resume", "settings", "multiplayer", "account", "leaveRoom"]);
  test.click("engine.menu.pause", '[data-toy-action="leaveRoom"]');
  await test.settle();
  assertEquals([test.room.calls, test.game.ui.screens.names], [["leave"], []]);
});

Deno.test("settings opened by Local Player 2: the Controls tab rebinds that Player's Input", async () => {
  const document = new FakeUiDocument();
  const game = createGame({ headless: true, ui: { document }, localPlayers: { max: 2 } });
  await game.start();
  game.localPlayers.join({ kind: "none" });
  using test = createScreensTest({ net: false, game: { game, document } });
  const second = game.localPlayers.player(1)!.input;
  const captures: string[] = [];
  const capture = (slot: string) => () => {
    captures.push(slot);
    return Promise.resolve("KeyK" as never);
  };
  (second as { captureNext: unknown }).captureNext = capture("slot 1");
  (game.input as { captureNext: unknown }).captureNext = capture("slot 0");
  test.screens.open("engine.menu.settings", { player: 1 });
  test.frame();
  test.click("engine.menu.settings", '[role="tab"][data-toy-tab="controls"]');
  test.frame();
  test.click(
    "engine.menu.settings",
    '.toy-rebind[data-toy-target="jump"] button[data-toy-text="engine.settings.rebind"]',
  );
  await test.settle();
  assertEquals(captures, ["slot 1"], "the capture listens to the Menu Owner's devices");
  assertEquals(second.bindings.glyphControl("jump", "keyboardMouse"), "KeyK");
  assert(game.input.bindings.glyphControl("jump", "keyboardMouse") !== "KeyK", "slot 0 untouched");
});

Deno.test("pause: Leave shows for a joined Menu Owner other than slot 0 and that Player leaves", async () => {
  const document = new FakeUiDocument();
  const game = createGame({ headless: true, ui: { document }, localPlayers: { max: 2 } });
  await game.start();
  game.localPlayers.join({ kind: "none" });
  using test = createScreensTest({ net: false, game: { game, document } });
  const actions = () =>
    test.root("engine.menu.pause").querySelectorAll("[data-toy-action]").map((item) =>
      item.getAttribute("data-toy-action")
    );
  test.screens.open("engine.menu.pause");
  test.frame();
  assertEquals(actions(), ["resume", "settings"], "slot 0 never leaves");
  test.game.ui.screens.pop();
  test.frame();

  const handle = test.screens.open("engine.menu.pause", { player: 1 });
  test.frame();
  assertEquals(handle.player, 1);
  assertEquals(actions(), ["resume", "settings", "leave"]);
  test.click("engine.menu.pause", '[data-toy-action="leave"]');
  assertEquals([test.left, test.game.ui.screens.names], [[1], []]);
  assertEquals(game.localPlayers.player(1), null);
});
