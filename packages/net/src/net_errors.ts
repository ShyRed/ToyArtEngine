/**
 * The net error catalog: TAE80xx (the TS client of the Game server, M06 contract §15). The C#
 * server's codes are TAE85xx–89xx (`ToyArtErrorCodes`). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const netErrorTemplates = {
  serverUnavailable: errorTemplate<{ serverUrl: string; reason: string }>()({
    code: "TAE8001",
    title: "Server unavailable",
    level: "warn",
    what: (p) => `The Game server at ${p.serverUrl} could not be used: ${p.reason}.`,
    why: () =>
      "The server could not be reached or the answer was not from a ToyArtEngine server; the Game continues with local settings.",
    fix: () => "Start the server (`deno task dev`) or pass createGame({ serverUrl }).",
  }),
  requestFailed: errorTemplate<
    { method: string; path: string; status: number; code: string; title: string }
  >()({
    code: "TAE8002",
    title: "Request failed",
    level: "error",
    what: (p) => `${p.method} ${p.path} answered ${p.status} ${p.code} "${p.title}".`,
    why: () => "The server answered with a problem; its code names the reason.",
    fix: (p) => `Read the entry of ${p.code} in docs/errors.md.`,
  }),
  notSignedIn: errorTemplate<{ site: string }>()({
    code: "TAE8003",
    title: "Not signed in",
    level: "error",
    what: (p) => `${p.site} needs a session, and no Account is signed in.`,
    why: () => "The call reads or writes data of the signed-in Account.",
    fix: () =>
      "Sign in first: game.net.auth.guest() or game.net.auth.login({ username, password }).",
  }),
  accountSettingsRejected: errorTemplate<{ reason: string }>()({
    code: "TAE8004",
    title: "Account settings rejected",
    level: "warn",
    what: (p) => `The Account's settings document could not be used: ${p.reason}.`,
    why: () =>
      "It does not parse, has a newer formatVersion than this build, or holds no valid unit; the local settings stay.",
    fix: () => "Change a setting to upload the local document again, or update the Game.",
  }),
  sessionEnded: errorTemplate<{ serverUrl: string }>()({
    code: "TAE8005",
    title: "Session ended",
    level: "warn",
    what: (p) => `The session with ${p.serverUrl} could not be refreshed; signed out locally.`,
    why: () =>
      "The refresh token expired, was revoked (sign-out elsewhere) or was reused (which revokes the session).",
    fix: () => "Sign in again.",
  }),
  invalidServerUrl: errorTemplate<{ serverUrl: string | null }>()({
    code: "TAE8006",
    title: "Invalid server URL",
    level: "error",
    what: (p) =>
      p.serverUrl === null
        ? "No serverUrl was given and there is no page origin."
        : `serverUrl "${p.serverUrl}" is not an absolute http(s) URL.`,
    why: () => "The net client needs the Game server's origin.",
    fix: () => 'Pass createGame({ serverUrl: "http://localhost:5080" }) (or createNetClient).',
  }),
  /**
   * M20 §11.5: the server answered `AddLocalPlayer` with `LocalPlayerRefused`, or a Local Player
   * slot without a seat acted in the Room. Logged at info; `game.room` lets the Local Player leave
   * again and shows `coop.roomFull` or `coop.notInRoom`.
   */
  localPlayerRefused: errorTemplate<{ slot: number; reason: string }>()({
    code: "TAE8007",
    title: "Local Player seat refused",
    level: "warn",
    what: (p) => `Local Player slot ${p.slot} has no seat in the Room: ${p.reason}.`,
    why: () =>
      "Local Players 2–4 join the Room as guest seats of this connection, and each counts against the Room's Player limit (ADR 0102).",
    fix: (p) =>
      p.reason === "full"
        ? "Play with fewer Local Players in this Room, or join a Room with free seats."
        : "Join a Room first; Local Players are seated after RoomJoined and again after each LevelStart.",
  }),
} as const;

/** Typed factories for every net error. */
export const netErrors = defineErrors(netErrorTemplates);
