/**
 * @toyart/net: the client of the Game server. Since M06: Accounts (guest, register, login,
 * upgrade, logout, session restore through the refresh cookie), authenticated HTTP and the
 * Account's copy of the `settings` document. Since M08: the Project documents and uploads clients
 * (`projectDocuments`, `projectAssets`) the editor saves through. Since M09: the realtime wire
 * protocol (generated codec, MessagePack writer and reader, quantization), the realtime client
 * (WebSocket transport, handshake, heartbeat and clock sync, reconnect and resume, Rooms, the
 * network simulator) and replication. Since M24 the client's implementation,
 * `createRealtimeClient`, is the sub-export `@toyart/net/realtime`; `createDeferredRealtimeClient`
 * loads it on first use (§5.2). Since M10: Game protocol descriptors,
 * Game Actions, events and Entity messages, ownership requests, the Room Level flow, and
 * replication of networked Level Entities (binding by Stable ID, holding, many owned Entities,
 * Edit ops).
 *
 * Imports only `@toyart/core` and `@toyart/world` (replication spawns Prefabs). The access token
 * lives only in memory (never in storage or a URL); the refresh token only in an httpOnly cookie
 * the server sets.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Package info: name, version and the engine packages it depends on. */
export const netInfo: PackageInfo = {
  name: "@toyart/net",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/world"],
};

export type {
  AccountInfo,
  AccountSettingsApi,
  GuestOptions,
  NetAuth,
  NetClient,
  NetClientOptions,
  NetHttp,
  NetResponse,
} from "./src/net_types.ts";
export { createNetClient } from "./src/net_client.ts";
export type {
  DocumentRevisionInfo,
  FetchedDocument,
  ProjectDocumentInfo,
  ProjectDocumentsClient,
  PutResult,
} from "./src/projects/project_documents.ts";
export type {
  ProjectAssetsClient,
  UploadedAssetInfo,
  UploadsManifestDocument,
  UploadsManifestEntry,
} from "./src/projects/project_assets.ts";
export { netErrors } from "./src/net_errors.ts";

// Generated wire protocol (M09 §3.2): types, MessageId, PROTOCOL_VERSION, PROTOCOL_SCHEMA_HASH,
// messageDirection, and the binary and JSON debug codecs. The codecs are a module of their own
// that the realtime transport loads with import() once a socket opens; toyartVite() keeps this
// re-export from pulling it into a Game's eager chunks (M18 §2.3).
export * from "./src/generated/protocol.g.ts";
export {
  decodeMessage,
  decodeMessageJson,
  encodeMessage,
  encodeMessageJson,
} from "./src/generated/protocol_codec.g.ts";

// Wire codec (M09 §4.1).
export { MessagePackWriter } from "./src/wire/msgpack_writer.ts";
export { MessagePackReader } from "./src/wire/msgpack_reader.ts";
export type { MessagePackType } from "./src/wire/msgpack_reader.ts";
export { CLIENT_DECODE_LIMITS } from "./src/wire/wire_limits.ts";
export type { WireLimits } from "./src/wire/wire_limits.ts";
export { decodeValue, encodeValue } from "./src/wire/value_codec.ts";

// Game protocols (M10 §12.1): descriptors, payload codecs, Game errors. The built-in descriptors
// (ChangeLevel, SaveNow, InventoryMove, InventoryDiscard, Saved, InventoryChanged) come with the
// generated protocol above.
export type {
  CriticalDataDescriptor,
  DataTableDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameErrorDef,
  GameEventDescriptor,
  PayloadCodec,
} from "./src/game/descriptors.ts";
export {
  decodePayload,
  defineCriticalData,
  defineDataTable,
  defineEntityMessage,
  defineGameAction,
  defineGameEvent,
  encodePayload,
  payloadCodec,
} from "./src/game/descriptors.ts";
export { GameActionError, type GameErrorInfo, gameErrorInfoOf } from "./src/game/game_errors.ts";
/** Helpers for generated Game protocol code only (`game_protocol.g.ts`). */
export * as protocolRuntime from "./src/game/protocol_runtime.ts";

// Realtime client (M09 §7.1, §13).
export type {
  ClockSync,
  ComponentNameTable,
  JoinedRoom,
  NetStats,
  NetTypeStats,
  NetworkSimulation,
  NetworkSimulationSettings,
  OwnershipOutcome,
  RealtimeClient,
  RealtimeClientOptions,
  RealtimeEncoding,
  RealtimeLevelFlow,
  RealtimeStatus,
  RealtimeTimers,
  WebSocketFactory,
  WebSocketLike,
  WelcomeInfo,
} from "./src/realtime/realtime_types.ts";
export { type RealtimeConnectionStage, realtimeErrors } from "./src/realtime/realtime_errors.ts";
// M24 §5.2: the implementation, createRealtimeClient, moved to `@toyart/net/realtime`; Games get a
// client that loads it on first use.
export {
  createDeferredRealtimeClient,
  type DeferredRealtimeClient,
  type RealtimeImplementation,
} from "./src/realtime/deferred_realtime_client.ts";
export { DEFAULT_GAME_ACTION_TIMEOUT_MS } from "./src/realtime/realtime_defaults.ts";
export { LOSS_RETRANSMIT_MS } from "./src/realtime/network_simulation.ts";
export { REALTIME_PATH, REALTIME_SUBPROTOCOLS } from "./src/realtime/realtime_url.ts";

// Critical Data (M12 §11.2): the client's store, the criticalData Resource, previews.
export type { CriticalDataSource, CriticalFailure } from "./src/critical/critical_store.ts";
export { CriticalDataResource, CriticalDataView } from "./src/critical/critical_store.ts";
export {
  CRITICAL_PARAMS_TIMEOUT_MS,
  type CriticalParamsOutcome,
} from "./src/critical/realtime_critical.ts";
export {
  criticalOutput,
  encodeLayoutData,
  encodePlacementData,
  encodeTerrainData,
  type GameplayObjectInput,
  type LayoutInput,
  type TerrainInput,
} from "./src/critical/critical_encode.ts";

// Replication (M09 §6, §10).
export * from "./src/replication/exports.ts";

// M13 §7 (NET-07, NET-23, WLD-11): Open World Chunk requests and the client Chunk stores.
export type {
  ChunkWantInput,
  EditOpRefData,
  KnownChunk,
  OpenWorldInfoData,
} from "./src/open_world/realtime_chunks.ts";
export {
  CHUNK_FLUSH_FALLBACK_MS,
  CHUNK_REFUSAL_LOG_INTERVAL_MS,
  CHUNK_RETRY_DELAY_MS,
  CHUNK_RETRY_MAX_DELAY_MS,
  MAX_CHUNKS_PER_CHUNK_RELEASE,
  MAX_OUTSTANDING_CHUNK_REQUESTS,
  MAX_WANTS_PER_CHUNK_REQUEST,
  RealtimeChunks,
  RELEASED_CHUNK_CACHE_SIZE,
} from "./src/open_world/realtime_chunks.ts";
export type { RealtimeChunksContext } from "./src/open_world/realtime_chunks.ts";
export type { ChunkSummaryData } from "./src/open_world/chunk_summary_store.ts";
export {
  ChunkSummariesResource,
  ChunkSummaryStore,
  ChunkSummaryView,
} from "./src/open_world/chunk_summary_store.ts";
export type { ChunkEditLayer, KitCellData } from "./src/open_world/edit_layer_store.ts";
export {
  EditLayersResource,
  EditLayerStore,
  EditLayerView,
} from "./src/open_world/edit_layer_store.ts";
export { kitGridKey } from "./src/open_world/edit_layer_ops.ts";
