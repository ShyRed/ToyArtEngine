import { assertEquals } from "@std/assert";
import type { FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import { accountSection } from "./account_screen.ts";
import { createScreensTest, type ScreensTest } from "./screens_test_kit.ts";

const ACCOUNT = "engine.menu.account";

/** The section shown (the one without `hidden`). */
function shownSection(root: FakeUiElement): string[] {
  return root.querySelectorAll("[data-toy-section]")
    .filter((section) => !section.hasAttribute("hidden"))
    .map((section) => section.getAttribute("data-toy-section")!);
}

/** Types into the inputs of the shown section: user name, then password. */
function typeCredentials(root: FakeUiElement, username: string, password: string): void {
  const section = root.querySelectorAll("[data-toy-section]")
    .find((candidate) => !candidate.hasAttribute("hidden"))!;
  const [name, secret] = section.querySelectorAll("input");
  name.setAttribute("value", username);
  secret.setAttribute("value", password);
}

/** Clicks the button with text key `key` in the shown section, then lets the request settle. */
async function press(test: ScreensTest, key: string): Promise<void> {
  test.click(ACCOUNT, `[data-toy-section]:not([hidden]) button[data-toy-text="${key}"]`);
  await test.settle();
}

/** The status line text. */
function status(root: FakeUiElement): string {
  return root.querySelectorAll('[role="status"]')[0].textContent;
}

Deno.test("accountSection picks the section by sign-in state", () => {
  assertEquals(accountSection(null), "signedOut");
  assertEquals(accountSection({ guest: true } as never), "guest");
  assertEquals(accountSection({ guest: false } as never), "registered");
});

Deno.test("Account: play as guest, keep the guest account, sign out", async () => {
  using test = createScreensTest();
  test.screens.open(ACCOUNT);
  test.frame();
  const root = test.root(ACCOUNT);
  assertEquals(shownSection(root), ["signedOut"]);
  assertEquals(status(root), "Not signed in");

  await press(test, "engine.menu.account.guest");
  assertEquals(shownSection(root), ["guest"]);
  assertEquals(status(root).includes("Guest 7"), true);

  typeCredentials(root, " toybox ", "pa55word");
  await press(test, "engine.menu.account.keepGuest");
  assertEquals(shownSection(root), ["registered"]);
  assertEquals(status(root).includes("toybox"), true);

  await press(test, "engine.menu.account.signOut");
  assertEquals(shownSection(root), ["signedOut"]);
  assertEquals(test.auth.calls, [
    "guest",
    'upgrade:{"username":"toybox","password":"pa55word"}',
    "logout",
  ]);
});

Deno.test("Account: sign in and create account send the typed credentials", async () => {
  using test = createScreensTest();
  test.screens.open(ACCOUNT);
  test.frame();
  const root = test.root(ACCOUNT);
  typeCredentials(root, "maker", "secret-1");
  await press(test, "engine.menu.account.createAccount");
  assertEquals(shownSection(root), ["registered"]);
  await press(test, "engine.menu.account.signOut");
  typeCredentials(root, "maker", "secret-1");
  await press(test, "engine.menu.account.signIn");
  assertEquals(test.auth.calls, [
    'register:{"username":"maker","password":"secret-1"}',
    "logout",
    'login:{"username":"maker","password":"secret-1"}',
  ]);
  const password = root.querySelectorAll('input[type="password"]')[0];
  assertEquals(password.getAttribute("autocomplete"), "current-password");
});

/** The values of every user name and password input of the Screen (hidden sections included). */
function typedValues(root: FakeUiElement): string[] {
  return root.querySelectorAll("input").map((input) => input.getAttribute("value") ?? "");
}

Deno.test("Account: no typed password stays in the DOM after a request succeeds", async () => {
  using test = createScreensTest();
  test.screens.open(ACCOUNT);
  test.frame();
  const root = test.root(ACCOUNT);
  typeCredentials(root, "maker", "secret-1");
  await press(test, "engine.menu.account.signIn");
  test.frame();
  assertEquals(shownSection(root), ["registered"]);
  assertEquals(typedValues(root).filter((value) => value !== ""), [], "cleared on sign-in");
  await press(test, "engine.menu.account.signOut");
  test.frame();
  assertEquals(shownSection(root), ["signedOut"]);
  assertEquals(typedValues(root).filter((value) => value !== ""), [], "nothing to show again");
  test.auth.failing = true;
  typeCredentials(root, "maker", "typo");
  await press(test, "engine.menu.account.signIn");
  assertEquals(typedValues(root).includes("typo"), true, "a failure keeps it to correct");
});

Deno.test("Account: a failed request shows a toast and keeps the section", async () => {
  using test = createScreensTest();
  test.screens.open(ACCOUNT);
  test.frame();
  test.auth.failing = true;
  await press(test, "engine.menu.account.guest");
  assertEquals(shownSection(test.root(ACCOUNT)), ["signedOut"]);
  assertEquals(test.toasts(), ["engine.menu.failed"]);
});

Deno.test("Account: without a net client only the status line shows", () => {
  using test = createScreensTest({ net: false, account: true });
  test.screens.open(ACCOUNT);
  test.frame();
  const root = test.root(ACCOUNT);
  assertEquals([shownSection(root), status(root)], [[], "Not signed in"]);
});
