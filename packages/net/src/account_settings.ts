/**
 * The Account's copy of the `settings` Data Document (M06 contract §13.1, §9.7):
 * `GET /api/account/settings` (200 the document, 204 none) and `PUT` (canonical text). The server
 * stores it per Project and never interprets its units; `@toyart/engine` validates and migrates it.
 *
 * Internal module.
 *
 * @module
 */

import { netErrors } from "./net_errors.ts";
import type { AccountInfo, AccountSettingsApi, NetHttp } from "./net_types.ts";

/** The route of the Account settings. */
export const ACCOUNT_SETTINGS_PATH = "/api/account/settings";

/** Creates the Account settings API; `account` reads the signed-in Account (TAE8003 when null). */
export function createAccountSettingsApi(
  http: NetHttp,
  account: () => AccountInfo | null,
): AccountSettingsApi {
  return {
    async get(options = {}) {
      if (account() === null) throw netErrors.notSignedIn({ site: "accountSettings.get()" });
      const response = await http.request<unknown>("GET", ACCOUNT_SETTINGS_PATH, {
        signal: options.signal,
      });
      return response.body === null ? null : JSON.stringify(response.body);
    },
    async put(text, options = {}) {
      if (account() === null) throw netErrors.notSignedIn({ site: "accountSettings.put()" });
      await http.request("PUT", ACCOUNT_SETTINGS_PATH, {
        body: text,
        headers: { "Content-Type": "application/json" },
        keepalive: options.keepalive === true,
      });
    },
  };
}
