/**
 * Default Screen `engine.menu.account` (M16 contract §17.1): The account Screen: guest, sign in, create account, keep this guest account and sign out.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";

/** The account Screen: guest, sign in, create account, keep this guest account and sign out. */
export const ACCOUNT_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.account",
  doc: "The account Screen: guest, sign in, create account, keep this guest account and sign out.",
  mount() {
    throw new Error("not implemented: ACCOUNT_SCREEN");
  },
});
