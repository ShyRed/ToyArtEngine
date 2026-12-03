/**
 * The World Map's Game server calls (EDT-21, M13 contract §11.4, §16.2): the server's Chunk list
 * (`GET /api/worlds/{worldId}/chunks`) and Generator Version upgrades
 * (`POST /api/worlds/{worldId}/upgrade`), sent through the editor's authenticated HTTP. Both
 * routes need a Project editor (ProjectEditor policy); the editor asks only when an Account is
 * signed in on a Game server and a Project id is known.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import { accountSignedIn, gameServerUnavailable } from "../session/mode.ts";

/** A Chunk's state on the server (C# `OpenWorldChunkState`). */
export type ServerChunkState = "evicted" | "loading" | "active" | "idle";

const SERVER_STATES: readonly ServerChunkState[] = ["evicted", "loading", "active", "idle"];

/** One Chunk of the server's list (C# `OpenWorldChunkStatus`). */
export interface ServerChunkStatus {
  readonly key: ChunkKey;
  readonly state: ServerChunkState;
  readonly revision: number;
  readonly lastEditSeq: number;
  readonly compactedThrough: number;
  readonly editOps: number;
  /** Generator Version per critical step id. */
  readonly generatorVersions: Readonly<Record<string, number>>;
}

/** The outcome of an upgrade (C# `OpenWorldUpgradeResult`). */
export interface ServerUpgradeResult {
  readonly upgraded: number;
  readonly failed: number;
  readonly errors: readonly string[];
}

/** The HTTP member of `NetClient` the World Map uses. */
export interface WorldMapHttp {
  request<T>(
    method: "GET" | "POST",
    path: string,
    options?: { readonly json?: unknown },
  ): Promise<{ readonly body: T | null }>;
}

/** The host members the World Map's server calls read. */
export interface WorldMapServerHost {
  readonly net: unknown;
  readonly projectId: string | null;
}

/** The route of a Game World's Chunk list. */
export function worldChunksPath(worldId: string): string {
  return `/api/worlds/${encodeURIComponent(worldId)}/chunks`;
}

/** The route of a Game World's upgrade. */
export function worldUpgradePath(worldId: string): string {
  return `/api/worlds/${encodeURIComponent(worldId)}/upgrade`;
}

/**
 * The HTTP client for the server Chunk list, or null when the editor has no Game server, no
 * signed-in Account or no Project (then the map shows the client's Chunks only).
 */
export function worldMapHttp(host: WorldMapServerHost): WorldMapHttp | null {
  if (host.net === null || host.projectId === null) return null;
  const http = (host.net as { readonly http?: WorldMapHttp }).http;
  if (http === undefined || gameServerUnavailable(host) || !accountSignedIn(host)) return null;
  return http;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function integer(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : 0;
}

/** A state sent as a name (any case) or as the enum's index. */
function parseState(value: unknown): ServerChunkState {
  if (typeof value === "number" && SERVER_STATES[value] !== undefined) return SERVER_STATES[value];
  const name = String(value).toLowerCase() as ServerChunkState;
  if (SERVER_STATES.includes(name)) return name;
  throw new Error(`a Chunk has the state "${String(value)}"`);
}

function parseChunk(value: unknown): ServerChunkStatus {
  if (!isRecord(value) || !isRecord(value.chunk)) throw new Error("a Chunk has no chunk key");
  const versions: Record<string, number> = {};
  if (isRecord(value.generatorVersions)) {
    for (const [step, version] of Object.entries(value.generatorVersions)) {
      versions[step] = integer(version);
    }
  }
  return {
    key: { x: integer(value.chunk.x), z: integer(value.chunk.z) },
    state: parseState(value.state),
    revision: integer(value.revision),
    lastEditSeq: integer(value.lastEditSeq),
    compactedThrough: integer(value.compactedThrough),
    editOps: integer(value.editOps),
    generatorVersions: versions,
  };
}

/** Parses the Chunk list (a JSON array); a malformed answer throws. */
export function parseServerChunks(json: unknown): ServerChunkStatus[] {
  if (!Array.isArray(json)) throw new Error("the answer is not a list of Chunks");
  return json.map(parseChunk);
}

/** Parses an upgrade answer; a malformed answer throws. */
export function parseUpgradeResult(json: unknown): ServerUpgradeResult {
  if (!isRecord(json)) throw new Error("the answer is not an upgrade result");
  return {
    upgraded: integer(json.upgraded),
    failed: integer(json.failed),
    errors: Array.isArray(json.errors) ? json.errors.map(String) : [],
  };
}

/** Fetches the server's Chunks of `worldId`. */
export async function fetchServerChunks(
  http: WorldMapHttp,
  worldId: string,
): Promise<ServerChunkStatus[]> {
  const answer = await http.request<unknown>("GET", worldChunksPath(worldId));
  return parseServerChunks(answer.body);
}

/** Upgrades `chunks` of `worldId` (null: every generated Chunk) to the current Generator Versions. */
export async function upgradeServerChunks(
  http: WorldMapHttp,
  worldId: string,
  chunks: readonly ChunkKey[] | null,
): Promise<ServerUpgradeResult> {
  const json = { chunks: chunks === null ? null : chunks.map(({ x, z }) => ({ x, z })) };
  const answer = await http.request<unknown>("POST", worldUpgradePath(worldId), { json });
  return parseUpgradeResult(answer.body);
}

/** A failed server call as one line ("TAE8002 ...: the first line of the message"). */
export function serverErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n", 1)[0];
}
