/**
 * The sandbox Account Screen (M06 contract §14.3, A11Y-11): opened from the pause menu, it shows
 * who is signed in on the Game server and offers the Account actions of `game.net.auth`.
 *
 * Content: the heading "Account", a status line (not signed in / playing as guest "Guest-7K2Q" /
 * signed in as a registered name, or "needs the game server" when the Game has no net client),
 * username and password fields (text-entry targets, so typing drives no Actions) and the buttons
 * Play as guest, Sign in, Create account, Keep this guest account (upgrade) and Sign out, then
 * Back. Which fields and buttons show depends on the state (signed out, guest, registered); they
 * all sit in one vertical focus group, which skips `[hidden]` items. While a request runs every
 * action is disabled. A failed request shows a danger toast with the problem's title (the server's
 * title for TAE8002, else the engine error's title).
 *
 * The net client arrives as the Screen's props (`accountNet(world)` reads the `net` Resource), so
 * headless tests pass a fake client.
 *
 * @module
 */

import {
  type AccountInfo,
  defineScreen,
  isToyArtError,
  type NetClient,
  type ScreenHost,
  type UiDocument,
  type UiElement,
  type World,
} from "@toyart/engine";
import { listItem, menuButton, uiDocument } from "./pause_screen.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    /** The Game's net client (M06 §13.2); null when Accounts are disabled. */
    net: NetClient | null;
  }
}

/** Props of the Account Screen. */
export interface AccountScreenProps {
  /** The Game's net client, or null (the Screen then only says it needs the server). */
  readonly net: NetClient | null;
}

/** What the status line and the visible controls follow. */
export type AccountState = "unavailable" | "signedOut" | "guest" | "registered";

/** The Account state of a net client. */
export function accountState(net: NetClient | null): AccountState {
  if (net === null) return "unavailable";
  const account = net.auth.account;
  if (account === null) return "signedOut";
  return account.guest ? "guest" : "registered";
}

/** The name the status line shows: a guest's display name, a registered Account's username. */
export function accountName(account: AccountInfo | null): string {
  if (account === null) return "";
  return account.guest ? account.displayName : (account.username ?? account.displayName);
}

/** The Game's `net` Resource (M06 §13.2): the client the Account Screen drives. */
export function accountNet(world: World): NetClient | null {
  return world.resource("net");
}

/** The title a toast shows for a failed request. */
export function failureTitle(error: unknown): string | null {
  if (!isToyArtError(error)) return null;
  const serverTitle = error.details.title;
  return error.code === "TAE8002" && typeof serverTitle === "string" ? serverTitle : error.title;
}

/** One Account action button and the states it shows in. */
interface ActionSpec {
  readonly key: string;
  readonly kind: "primary" | "secondary";
  readonly states: readonly AccountState[];
  readonly run: (net: NetClient, credentials: Credentials) => Promise<unknown>;
}

interface Credentials {
  readonly username: string;
  readonly password: string;
}

/** The actions in screen order (§14.3). */
const ACTIONS: readonly ActionSpec[] = [
  {
    key: "sandbox.account.guest",
    kind: "primary",
    states: ["signedOut"],
    run: (net) => net.auth.guest(),
  },
  {
    key: "sandbox.account.signIn",
    kind: "secondary",
    states: ["signedOut", "guest"],
    run: (net, credentials) => net.auth.login(credentials),
  },
  {
    key: "sandbox.account.create",
    kind: "secondary",
    states: ["signedOut"],
    run: (net, credentials) => net.auth.register(credentials),
  },
  {
    key: "sandbox.account.keepGuest",
    kind: "primary",
    states: ["guest"],
    run: (net, credentials) => net.auth.upgrade(credentials),
  },
  {
    key: "sandbox.account.signOut",
    kind: "secondary",
    states: ["guest", "registered"],
    run: (net) => net.auth.logout(),
  },
];

/** States in which the username and password fields show. */
const FIELD_STATES: readonly AccountState[] = ["signedOut", "guest"];

/** A labelled text-entry field (`<label><span>Label</span><input></label>`). */
function field(
  document: UiDocument,
  labelKey: string,
  type: "text" | "password",
  autocomplete: string,
): { readonly label: UiElement; readonly input: UiElement } {
  const label = document.createElement("label");
  label.setAttribute("class", "toy-text");
  const text = document.createElement("span");
  text.setAttribute("data-toy-text", labelKey);
  const input = document.createElement("input");
  input.setAttribute("type", type);
  input.setAttribute("autocomplete", autocomplete);
  input.setAttribute("spellcheck", "false");
  label.append(text, " ", input);
  return { label, input };
}

/** The current text of an `<input>` (empty where the element has none, as on SVG). */
export function inputValue(input: UiElement): string {
  const value = (input as unknown as { value?: unknown }).value;
  return typeof value === "string" ? value : "";
}

function clearInput(input: UiElement): void {
  (input as unknown as { value?: string }).value = "";
}

/** Builds the Screen into `host.element`. */
function mountAccount(host: ScreenHost<AccountScreenProps>): void {
  const { net } = host.props;
  const ui = host.ui;
  const document = uiDocument(ui);
  let busy = false;

  const title = document.createElement("h1");
  title.setAttribute("class", "toy-heading");
  title.setAttribute("data-toy-text", "sandbox.account.title");
  title.setAttribute("data-toy-screen-title", "");
  const status = document.createElement("p");
  status.setAttribute("class", "toy-text");
  status.setAttribute("data-toy-account-status", "");
  ui.message(status, "sandbox.account.status", {
    state: () => accountState(net),
    name: () => accountName(net?.auth.account ?? null),
  });

  const username = field(document, "sandbox.account.username", "text", "username");
  const password = field(document, "sandbox.account.password", "password", "current-password");
  const list = document.createElement("ul");
  list.setAttribute("class", "toy-list");
  list.setAttribute("role", "list");
  for (const { label } of [username, password]) {
    const item = listItem(document, label);
    ui.hidden(item, () => !FIELD_STATES.includes(accountState(net)));
    list.append(item);
  }

  const run = async (action: ActionSpec) => {
    if (net === null || busy) return;
    busy = true;
    try {
      await action.run(net, {
        username: inputValue(username.input),
        password: inputValue(password.input),
      });
      clearInput(password.input);
    } catch (error) {
      const text = failureTitle(error);
      ui.toasts.show(
        text === null
          ? { key: "sandbox.account.failed", kind: "danger" }
          : { text, kind: "danger" },
      );
    } finally {
      busy = false;
    }
  };
  for (const action of ACTIONS) {
    const button = menuButton(document, action.key, action.kind, () => void run(action));
    button.setAttribute("data-toy-account-action", action.key.slice("sandbox.account.".length));
    ui.attribute(button, "disabled", () => busy);
    const item = listItem(document, button);
    ui.hidden(item, () => !action.states.includes(accountState(net)));
    list.append(item);
  }
  list.append(
    listItem(document, menuButton(document, "hint.back", "secondary", () => host.close())),
  );

  host.element.append(title, status, list);
  host.focusGroup(list);
}

/** The Account Screen (`ui.screens.push(accountScreen, { net })`); Ticks keep the pause hold. */
export const accountScreen = defineScreen<AccountScreenProps>({
  name: "account",
  doc: "Account menu: guest, sign in, create account, keep the guest account, sign out.",
  mount: mountAccount,
});
