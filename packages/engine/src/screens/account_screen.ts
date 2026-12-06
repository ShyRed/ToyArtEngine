/**
 * Default Screen `engine.menu.account` (M16 contract §17.1): the Account Screen over
 * `game.net.auth`. A status line shows the signed-in name (or "Not signed in"); below it one of
 * three sections, chosen by the sign-in state and switched as it changes:
 *
 * - signed out: Play as guest, or a user name and password with Sign in and Create account;
 * - a Guest Account: Keep this guest account (a user name and password, `auth.upgrade`) and Sign
 *   out;
 * - a registered Account: Sign out.
 *
 * Password fields are plain `<input type="password">` with `autocomplete` hints. A failed request
 * shows a localized toast. Without a net client only the status line shows.
 *
 * @module
 */

import type { AccountInfo, NetAuth } from "@toyart/net";
import { defineScreen, type ScreenDefinition, type UiElement, type UiRuntime } from "@toyart/ui";
import {
  failureToast,
  inputText,
  labelledInput,
  screenButton,
  screenElement,
  screensContextOf,
  screenTitle,
} from "./screen_context.ts";

/** Which section the Account Screen shows. */
export type AccountSection = "signedOut" | "guest" | "registered";

/** The section for an Account (null: signed out). */
export function accountSection(account: AccountInfo | null): AccountSection {
  if (account === null) return "signedOut";
  return account.guest ? "guest" : "registered";
}

/** A section element holding `children`, marked with `data-toy-section`. */
function section(ui: UiRuntime, name: AccountSection, children: UiElement[]): UiElement {
  const element = screenElement(ui, "div", "toy-account__section");
  element.setAttribute("data-toy-section", name);
  element.append(...children);
  return element;
}

/** The three sections and how they reach `auth`. */
function buildSections(
  ui: UiRuntime,
  auth: NetAuth,
  run: (request: () => Promise<unknown>) => void,
) {
  const signIn = {
    name: labelledInput(ui, "engine.menu.account.username", "text", "username"),
    password: labelledInput(ui, "engine.menu.account.password", "password", "current-password"),
  };
  const credentials = (fields: typeof signIn) => ({
    username: inputText(fields.name.input).trim(),
    password: inputText(fields.password.input),
  });
  const keep = {
    name: labelledInput(ui, "engine.menu.account.username", "text", "username"),
    password: labelledInput(ui, "engine.menu.account.password", "password", "new-password"),
  };
  const signOut = () => run(() => auth.logout());
  return {
    signedOut: section(ui, "signedOut", [
      screenButton(ui, "engine.menu.account.guest", () => run(() => auth.guest())),
      signIn.name.label,
      signIn.password.label,
      screenButton(
        ui,
        "engine.menu.account.signIn",
        () => run(() => auth.login(credentials(signIn))),
      ),
      screenButton(
        ui,
        "engine.menu.account.createAccount",
        () => run(() => auth.register(credentials(signIn))),
      ),
    ]),
    guest: section(ui, "guest", [
      keep.name.label,
      keep.password.label,
      screenButton(
        ui,
        "engine.menu.account.keepGuest",
        () => run(() => auth.upgrade(credentials(keep))),
      ),
      screenButton(ui, "engine.menu.account.signOut", signOut),
    ]),
    registered: section(ui, "registered", [
      screenButton(ui, "engine.menu.account.signOut", signOut),
    ]),
  };
}

/** The account Screen: guest, sign in, create account, keep this guest account and sign out. */
export const ACCOUNT_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.account",
  doc: "The account Screen: guest, sign in, create account, keep this guest account and sign out.",
  labelKey: "engine.menu.account",
  mount(host) {
    const ui = host.ui;
    const net = screensContextOf(host.world).host.net;
    const status = screenElement(ui, "p", "toy-text toy-account__status");
    status.setAttribute("role", "status");
    const body = screenElement(ui, "div", "toy-account");
    host.element.append(screenTitle(ui, "engine.menu.account.title"), status, body);
    if (net === null) {
      status.setAttribute("data-toy-text", "engine.menu.account.notSignedIn");
      return;
    }
    const auth = net.auth;
    let open = true;
    const run = (request: () => Promise<unknown>) => {
      request().catch(() => {
        if (open) failureToast(ui, "engine.menu.failed");
      });
    };
    const sections = buildSections(ui, auth, run);
    body.append(sections.signedOut, sections.guest, sections.registered);
    host.focusGroup(body);

    let renderedLocale = -1;
    const render = () => {
      renderedLocale = ui.localization.version;
      const account = auth.account;
      status.textContent = account === null
        ? ui.localization.t("engine.menu.account.notSignedIn")
        : ui.localization.t("engine.menu.account.signedInAs", { name: account.displayName });
      const shown = accountSection(account);
      for (const name of ["signedOut", "guest", "registered"] as const) {
        sections[name].toggleAttribute("hidden", name !== shown);
      }
    };
    // The sign-in state and the locale both re-render the status line and the sections.
    const bound = ui.bind(() => auth.version, {
      equals: (previous, next) => previous === next && renderedLocale === ui.localization.version,
    });
    render();
    bound.watch(render);
    return {
      dispose() {
        open = false;
        bound.dispose();
      },
    };
  },
});
