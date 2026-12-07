/**
 * The sandbox Account Screen (M06 contract §14.3, §16.5) on the fake document with a fake net
 * client: the status line and the visible actions per state (signed out, guest, registered, no
 * server), the actions call `net.auth` with the typed credentials, a failed request shows a danger
 * toast with the problem title, and the German strings.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  type AccountInfo,
  createGame,
  type HeadlessGame,
  type NetClient,
  setLogLevel,
} from "@toyart/engine";
import { netErrors } from "@toyart/net";
import {
  FakeUiDocument,
  type FakeUiElement,
} from "../../../../packages/ui/src/testing/fake_dom.ts";
import { sandboxLevels } from "../levels/levels_by_name.ts";
import { sandboxProject } from "../../toyart.project.ts";
import { accountName, accountScreen, accountState, failureTitle } from "./account_screen.ts";

setLogLevel("physics", "error");

/** An Account as the fake server returns it. */
function account(guest: boolean, name: string): AccountInfo {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    displayName: guest ? name : "Toy Fan",
    username: guest ? null : name,
    guest,
    roles: ["player"],
    createdAt: "2026-11-30T10:00:00Z",
    lastSeenAt: "2026-11-30T10:00:00Z",
  };
}

/** A fake net client that records calls; `failNext` makes the next call reject. */
function fakeNet() {
  const calls: string[] = [];
  let current: AccountInfo | null = null;
  let version = 0;
  let failure: Error | null = null;
  const settle = <T>(name: string, next: () => T): Promise<T> => {
    calls.push(name);
    if (failure !== null) {
      const error = failure;
      failure = null;
      return Promise.reject(error);
    }
    const value = next();
    version++;
    return Promise.resolve(value);
  };
  const signIn = (info: AccountInfo) => (current = info);
  const net: NetClient = {
    serverUrl: "http://localhost:5080",
    auth: {
      get account() {
        return current;
      },
      get version() {
        return version;
      },
      restore: () => Promise.resolve(current),
      guest: () => settle("guest", () => signIn(account(true, "Guest-7K2Q"))),
      register: (c) =>
        settle(`register ${c.username}/${c.password}`, () => signIn(account(false, c.username))),
      login: (c) =>
        settle(`login ${c.username}/${c.password}`, () => signIn(account(false, c.username))),
      upgrade: (c) =>
        settle(`upgrade ${c.username}/${c.password}`, () => signIn(account(false, c.username))),
      logout: () => settle("logout", () => void (current = null)),
      onChange: () => () => {},
    },
    http: { request: () => Promise.reject(new Error("not used")) },
    accountSettings: { get: () => Promise.resolve(null), put: () => Promise.resolve() },
    projectDocuments: () => {
      throw new Error("not used");
    },
    projectAssets: () => {
      throw new Error("not used");
    },
    dispose() {},
  };
  return { net, calls, failNext: (error: Error) => (failure = error) };
}

/** A started headless sandbox Game on the fake document with the Account Screen pushed. */
async function openAccount(net: NetClient | null, locale?: string): Promise<{
  game: HeadlessGame;
  root: FakeUiElement;
}> {
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: sandboxLevels.hello,
    ui: { document },
  });
  await game.start();
  if (locale !== undefined) game.ui.localization.setLocale(locale);
  game.ui.screens.push(accountScreen, { net });
  game.step(1);
  const root = document.querySelectorAll('[data-toy-screen="account"]')[0];
  assert(root !== undefined, "the Account Screen is attached");
  return { game, root };
}

/** The visible action names (`data-toy-account-action` of buttons outside `[hidden]` items). */
function visibleActions(root: FakeUiElement): string[] {
  return root.querySelectorAll("[data-toy-account-action]")
    .filter((button) => button.closest("[hidden]") === null)
    .map((button) => button.getAttribute("data-toy-account-action")!);
}

function statusText(root: FakeUiElement): string | null {
  return root.querySelector("[data-toy-account-status]")!.textContent;
}

function inputs(root: FakeUiElement): FakeUiElement[] {
  return root.querySelectorAll("input");
}

function type(input: FakeUiElement, text: string): void {
  (input as unknown as { value: string }).value = text;
}

/** Clicks an action and lets its promise settle, then flushes the UI. */
async function click(game: HeadlessGame, root: FakeUiElement, action: string): Promise<void> {
  root.querySelector(`[data-toy-account-action="${action}"]`)!.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  game.step(1);
}

Deno.test("signed out: status, both fields and guest / sign in / create account", async () => {
  const { net } = fakeNet();
  const { game, root } = await openAccount(net);
  try {
    assertEquals(root.querySelector("h1")?.textContent, "Account");
    assertEquals(statusText(root), "Not signed in");
    assertEquals(visibleActions(root), ["guest", "signIn", "create"]);
    assertEquals(inputs(root).map((i) => i.getAttribute("type")), ["text", "password"]);
    assert(inputs(root).every((input) => input.closest("[hidden]") === null));
    assertEquals(game.input.contexts.stack.at(-1), "menu", "typing goes to text-entry targets");
  } finally {
    game.stop();
  }
});

Deno.test("play as guest, keep the guest account, sign out", async () => {
  const { net, calls } = fakeNet();
  const { game, root } = await openAccount(net);
  try {
    await click(game, root, "guest");
    assertEquals(statusText(root), "Playing as guest Guest-7K2Q");
    assertEquals(visibleActions(root), ["signIn", "keepGuest", "signOut"]);

    const [username, password] = inputs(root);
    type(username, "toyfan");
    type(password, "correct horse battery");
    await click(game, root, "keepGuest");
    assertEquals(statusText(root), "Signed in as toyfan");
    assertEquals(visibleActions(root), ["signOut"]);
    assert(inputs(root).every((input) => input.closest("[hidden]") !== null), "fields hidden");
    assertEquals((password as unknown as { value: string }).value, "", "password cleared");

    await click(game, root, "signOut");
    assertEquals(statusText(root), "Not signed in");
    assertEquals(calls, ["guest", "upgrade toyfan/correct horse battery", "logout"]);
  } finally {
    game.stop();
  }
});

Deno.test("sign in and create account send the typed credentials", async () => {
  const { net, calls } = fakeNet();
  const { game, root } = await openAccount(net);
  try {
    const [username, password] = inputs(root);
    type(username, "builder");
    type(password, "a long password");
    await click(game, root, "create");
    await click(game, root, "signOut");
    type(password, "a long password");
    await click(game, root, "signIn");
    assertEquals(calls, [
      "register builder/a long password",
      "logout",
      "login builder/a long password",
    ]);
    assertEquals(accountName(net.auth.account), "builder");
  } finally {
    game.stop();
  }
});

Deno.test("a failed request shows a danger toast with the server's problem title", async () => {
  const { net, failNext } = fakeNet();
  const { game, root } = await openAccount(net);
  try {
    failNext(
      netErrors.requestFailed({
        method: "POST",
        path: "/api/auth/login",
        status: 401,
        code: "TAE8601",
        title: "Username or password is wrong",
      }),
    );
    await click(game, root, "signIn");
    assertEquals(game.ui.toasts.count, 1);
    const toast = root.ownerDocument.querySelectorAll('[data-toy-toast="danger"] .toy-text')[0];
    assertEquals(toast?.textContent, "Username or password is wrong");
    assertEquals(statusText(root), "Not signed in");

    failNext(netErrors.serverUnavailable({ serverUrl: net.serverUrl, reason: "offline" }));
    await click(game, root, "guest");
    assertEquals(game.ui.toasts.count, 2);
  } finally {
    game.stop();
  }
});

Deno.test("without a net client the Screen says it needs the game server and offers no action", async () => {
  const { game, root } = await openAccount(null);
  try {
    assertEquals(statusText(root), "Accounts need the game server");
    assertEquals(visibleActions(root), []);
  } finally {
    game.stop();
  }
});

Deno.test("German strings", async () => {
  const { net } = fakeNet();
  const { game, root } = await openAccount(net, "de");
  try {
    assertEquals(root.querySelector("h1")?.textContent, "Konto");
    assertEquals(statusText(root), "Nicht angemeldet");
    await click(game, root, "guest");
    assertEquals(statusText(root), "Als Gast Guest-7K2Q unterwegs");
  } finally {
    game.stop();
  }
});

Deno.test("accountState and failureTitle", () => {
  const { net } = fakeNet();
  assertEquals(accountState(null), "unavailable");
  assertEquals(accountState(net), "signedOut");
  assertEquals(failureTitle(new Error("plain")), null);
  assertEquals(
    failureTitle(netErrors.notSignedIn({ site: "accountSettings.get" })),
    "Not signed in",
  );
  assertEquals(accountName(account(false, "toyfan")), "toyfan");
  assertEquals(accountName(null), "");
});
