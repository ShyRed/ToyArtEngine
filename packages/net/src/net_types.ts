/**
 * Public types of the Game server client (M06 contract §13.1; M08 §12.1 adds the Project clients).
 *
 * @module
 */

import type { ProjectAssetsClient } from "./projects/project_assets.ts";
import type { RealtimeTimers } from "./realtime/realtime_types.ts";
import type { ProjectDocumentsClient } from "./projects/project_documents.ts";

/** An Account as the server describes it (AccountDto, §9.7). */
export interface AccountInfo {
  readonly id: string;
  readonly displayName: string;
  /** Lower-case username; null for Guest Accounts. */
  readonly username: string | null;
  readonly guest: boolean;
  /** Sorted roles: "player" always, "editor" and "admin" when granted. */
  readonly roles: readonly string[];
  /** ISO 8601 UTC. */
  readonly createdAt: string;
  /** ISO 8601 UTC: the last sign-in or refresh. */
  readonly lastSeenAt: string;
}

/** Options of `createNetClient`. */
export interface NetClientOptions {
  /** Server origin. Default: the page origin (`location.origin`); required where there is none (TAE8006). */
  readonly serverUrl?: string;
  /** Injected fetch (tests, headless). Default: globalThis.fetch. */
  readonly fetch?: typeof fetch;
  /**
   * The session's clock (a test seam, M24 §6.2): `wallClock` (Unix ms) times the Access Token's
   * expiry and `timers` schedule its background refresh. Default: `Date.now` and `setTimeout`.
   */
  readonly clock?: {
    readonly wallClock: () => number;
    readonly timers: RealtimeTimers;
  };
}

/** One HTTP answer of `NetHttp.request`. */
export interface NetResponse<T> {
  readonly status: number;
  /** The parsed JSON body, or null for an empty answer (204). */
  readonly body: T | null;
  readonly headers: Headers;
  /** The body text exactly as received ("" for an empty answer); project documents read it (M08). */
  readonly text: string;
  /** With the `binary` option: the bytes of a successful non-JSON answer (blobs, M08). */
  readonly bytes?: ArrayBuffer;
}

/** Authenticated HTTP requests to the Game server. */
export interface NetHttp {
  /**
   * Sends a request to `serverUrl + path` with `Authorization: Bearer <access token>` when signed
   * in. A 401 TAE8606 triggers one refresh and one retry. Proactively refreshes when the token
   * expires within 60 s. A `keepalive` request (pagehide) gets neither: it is sent at once.
   * Problem answers throw TAE8002 (details: status, code, title, problems);
   * network failures and non-JSON answers from a non-server origin throw TAE8001.
   */
  request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options?: {
      readonly json?: unknown;
      readonly body?: BodyInit;
      readonly headers?: Readonly<Record<string, string>>;
      readonly signal?: AbortSignal;
      readonly keepalive?: boolean;
      /** Read a successful non-JSON answer as bytes (`NetResponse.bytes`) instead of text. */
      readonly binary?: boolean;
    },
  ): Promise<NetResponse<T>>;
}

/** Options of `NetAuth.guest`. */
export interface GuestOptions {
  readonly displayName?: string;
  /**
   * `false` signs in a tab-scoped guest (M09 contract §12, DEV-22): the server creates the Guest
   * Account and returns an Access Token without a Refresh Token or cookie, so this session is
   * never refreshed (it ends when the token expires; realtime connections resume with Resume
   * Tokens) and other tabs keep their own sign-in. Default `true`.
   */
  readonly persistent?: boolean;
}

/** Sign-in state and the sign-in methods. */
export interface NetAuth {
  /** The signed-in Account, or null. */
  readonly account: AccountInfo | null;
  /** Increments on every sign-in, sign-out and account change. */
  readonly version: number;
  /** Uses the refresh cookie (POST /api/auth/refresh); null when there is no session. Never throws for "no session". */
  restore(options?: { readonly signal?: AbortSignal }): Promise<AccountInfo | null>;
  /** Signs in as a new Guest Account (tab-scoped with `persistent: false`). */
  guest(options?: GuestOptions): Promise<AccountInfo>;
  /** Creates a registered Account and signs in. */
  register(
    credentials: {
      readonly username: string;
      readonly password: string;
      readonly displayName?: string;
    },
  ): Promise<AccountInfo>;
  /** Signs in with username and password. */
  login(
    credentials: { readonly username: string; readonly password: string },
  ): Promise<AccountInfo>;
  /** Turns the signed-in guest into a registered Account, keeping its id and data. */
  upgrade(
    credentials: {
      readonly username: string;
      readonly password: string;
      readonly displayName?: string;
    },
  ): Promise<AccountInfo>;
  /** Revokes the session on the server and forgets the access token; resolves even when offline. */
  logout(): Promise<void>;
  /** Called with the new Account (or null) after every change of `version`; returns the unsubscribe function. */
  onChange(listener: (account: AccountInfo | null) => void): () => void;
}

/** The Account's copy of the `settings` Data Document for this server's Project. */
export interface AccountSettingsApi {
  /** The Account's settings document text for this server's Project, or null (204). TAE8003 when signed out. */
  get(options?: { readonly signal?: AbortSignal }): Promise<string | null>;
  /** Stores canonical settings text. `keepalive` for pagehide. TAE8003 when signed out. */
  put(text: string, options?: { readonly keepalive?: boolean }): Promise<void>;
}

/** The client of one Game server: auth, HTTP and the Account settings. */
export interface NetClient {
  /** The server origin requests go to. */
  readonly serverUrl: string;
  readonly auth: NetAuth;
  readonly http: NetHttp;
  readonly accountSettings: AccountSettingsApi;
  /** The documents of a Project (M08 §12.1): Levels, Prefabs and data documents with Revision checks. */
  projectDocuments(projectId: string): ProjectDocumentsClient;
  /** The uploads of a Project (M08 §12.1, §14.2): list, upload, delete, the uploads manifest. */
  projectAssets(projectId: string): ProjectAssetsClient;
  /** Stops timers and listeners; does not sign out. */
  dispose(): void;
}
