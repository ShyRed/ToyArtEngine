import { assertEquals } from "@std/assert";
import type { FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import { createScreensTest, roomInfo, type ScreensTest } from "./screens_test_kit.ts";

const ROOMS = "engine.menu.rooms";

/** The Room browser opened from the main menu (so a join closes both). */
async function openBrowser(test: ScreensTest): Promise<FakeUiElement> {
  test.click("engine.menu.main", '[data-toy-action="multiplayer"]');
  await test.settle(); // the first list answer
  return test.root(ROOMS);
}

/** The Room ids of the listed rows. */
function listed(root: FakeUiElement): string[] {
  return root.querySelectorAll("[data-toy-room]").map((join) =>
    join.getAttribute("data-toy-room")!
  );
}

/** The button whose text key is `key`. */
function button(key: string): string {
  return `button[data-toy-text="${key}"]`;
}

Deno.test("Room browser: lists the open Rooms and refreshes them on its timer and on Refresh", async () => {
  using test = createScreensTest({ mainMenu: true });
  test.room.rooms = [roomInfo("a", 2), roomInfo("b")];
  const root = await openBrowser(test);
  assertEquals(listed(root), ["a", "b"]);
  const row = root.querySelectorAll(".toy-room .toy-text")[0];
  assertEquals(row.textContent.startsWith("level.yard · "), true);
  assertEquals(
    root.querySelectorAll('[data-toy-text="engine.menu.rooms.empty"]')[0].hasAttribute("hidden"),
    true,
  );

  test.room.rooms = [];
  test.timers.tick();
  await test.settle();
  assertEquals(listed(root), []);
  assertEquals(
    root.querySelectorAll('[data-toy-text="engine.menu.rooms.empty"]')[0].hasAttribute("hidden"),
    false,
  );

  test.room.rooms = [roomInfo("c")];
  test.click(ROOMS, button("engine.menu.rooms.refresh"));
  await test.settle();
  assertEquals(listed(root), ["c"]);
  assertEquals(test.room.calls, ["list", "list", "list"]);
});

Deno.test("Room browser: joining a listed Room closes the browser and the main menu", async () => {
  using test = createScreensTest({ mainMenu: true });
  test.room.rooms = [roomInfo("a")];
  await openBrowser(test);
  test.click(ROOMS, '[data-toy-room="a"]');
  await test.settle();
  assertEquals(test.room.calls.at(-1), 'join:{"roomId":"a"}');
  assertEquals(test.game.ui.screens.names, []);
  assertEquals(test.timers.running, 0, "the refresh timer stops with the Screen");
});

Deno.test("Room browser: join by Join Code, create, create private and quick join", async () => {
  using test = createScreensTest();
  const reopen = async () => {
    test.screens.open(ROOMS);
    await test.settle();
    return test.root(ROOMS);
  };
  const root = await reopen();
  root.querySelectorAll("input")[0].setAttribute("value", "  ab12 ");
  test.click(ROOMS, button("engine.menu.rooms.joinByCode"));
  await test.settle();
  await reopen();
  test.click(ROOMS, button("engine.menu.rooms.create"));
  await test.settle();
  await reopen();
  test.click(ROOMS, button("engine.menu.rooms.createPrivate"));
  await test.settle();
  await reopen();
  test.click(ROOMS, button("engine.menu.rooms.quickJoin"));
  await test.settle();
  assertEquals(test.room.calls.filter((call) => call !== "list"), [
    'join:{"joinCode":"AB12"}',
    "create:{}",
    'create:{"isPrivate":true}',
    "quickJoin",
  ]);
  assertEquals(test.game.ui.screens.names, []);
});

Deno.test("Room browser: a failed join keeps it open with a toast; a failing refresh toasts once", async () => {
  using test = createScreensTest();
  test.screens.open(ROOMS);
  await test.settle();
  test.room.failing = true;
  test.click(ROOMS, button("engine.menu.rooms.quickJoin"));
  await test.settle();
  assertEquals(test.game.ui.screens.names, [ROOMS]);
  assertEquals(test.toasts(), ["engine.menu.failed"]);

  test.timers.tick();
  await test.settle();
  test.timers.tick();
  await test.settle();
  assertEquals(
    test.toasts(),
    ["engine.menu.failed", "engine.menu.failed"],
    "one per failure streak",
  );
});
