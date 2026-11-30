/**
 * `NetAuth` (M06 contract §13.1, §9.7): guest, register, login, upgrade, logout and session
 * restore through the refresh cookie. Sign-in answers set the cookie on the server's side; this
 * module only keeps the access token in the session closure.
 *
 * Internal module.
 *
 * @module
 */

import type { NetHttp } from "./net_types.ts";
import type { Sender } from "./http_client.ts";
import { CSRF_HEADERS, type Session } from "./session.ts";
import { netErrors } from "./net_errors.ts";
import type { AccountInfo, NetAuth } from "./net_types.ts";

/** Registered credentials (register, upgrade). */
interface NewCredentials {
  readonly username: string;
  readonly password: string;
  readonly displayName?: string;
}

/** The JSON body of register and upgrade (no `displayName` key when none is given). */
function credentialsBody(credentials: NewCredentials): Record<string, string> {
  const body: Record<string, string> = {
    username: credentials.username,
    password: credentials.password,
  };
  if (credentials.displayName !== undefined) body.displayName = credentials.displayName;
  return body;
}

/** Creates `NetAuth` over the session, the raw sender and the authorized HTTP client. */
export function createNetAuth(send: Sender, http: NetHttp, session: Session): NetAuth {
  return {
    get account() {
      return session.account;
    },
    get version() {
      return session.version;
    },
    restore(options = {}) {
      return session.refreshAccount(options.signal);
    },
    async guest(options = {}) {
      const json = options.displayName === undefined ? {} : { displayName: options.displayName };
      const response = await send("POST", "/api/auth/guest", { json });
      return session.signIn(response.body);
    },
    async register(credentials) {
      const response = await send("POST", "/api/auth/register", {
        json: credentialsBody(credentials),
      });
      return session.signIn(response.body);
    },
    async login(credentials) {
      const response = await send("POST", "/api/auth/login", {
        json: {
          provider: "password",
          username: credentials.username,
          password: credentials.password,
        },
      });
      return session.signIn(response.body);
    },
    async upgrade(credentials): Promise<AccountInfo> {
      if (session.account === null) throw netErrors.notSignedIn({ site: "auth.upgrade()" });
      const response = await http.request("POST", "/api/auth/upgrade", {
        json: credentialsBody(credentials),
      });
      return session.signIn(response.body);
    },
    async logout() {
      try {
        await send("POST", "/api/auth/logout", { headers: CSRF_HEADERS });
      } catch {
        // Offline or already signed out on the server: forgetting the token locally is enough.
      } finally {
        session.signOut();
      }
    },
    onChange: (listener) => session.onChange(listener),
  };
}
