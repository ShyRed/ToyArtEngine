/**
 * The realtime error catalog: TAE81xx (the realtime client, the wire codec and replication, M09
 * contract §13). The C# server's realtime codes are TAE89xx (`ToyArtErrorCodes`); the protocol
 * codegen's TAE8201 lives in `protocol/codegen/codegen_errors.ts`. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** Where a TAE8101 connection failure happened (`details.stage`). */
export type RealtimeConnectionStage = "open" | "handshake";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const realtimeErrorTemplates = {
  /**
   * `stage` is "open" when the socket never opened (the factory threw, or it closed or timed out
   * before `open`: a server without `/ws`) and "handshake" when it opened and then failed (a
   * non-final `Refused`, no Welcome in time, a close or a drop after open).
   */
  connectionFailed: errorTemplate<
    { url: string; reason: string; stage: RealtimeConnectionStage }
  >()({
    code: "TAE8101",
    title: "Realtime connection failed",
    level: "error",
    what: (p) => `The realtime connection to ${p.url} failed: ${p.reason}.`,
    why: () =>
      "The WebSocket could not open, or the server sent no Welcome in time; the client keeps retrying with backoff.",
    fix: () =>
      "Start the Game server (`deno task dev`) and check that serverUrl points at it and that its origin allowlist accepts this page.",
  }),
  versionMismatch: errorTemplate<
    { clientProtocolVersion: number; serverProtocolVersion: number }
  >()(
    {
      code: "TAE8102",
      title: "Protocol version mismatch",
      level: "error",
      what: (p) =>
        `This client speaks protocol version ${p.clientProtocolVersion}, the server ${p.serverProtocolVersion}.`,
      why: () =>
        "The Game was updated on one side only; the two builds cannot understand each other's messages.",
      fix: () => "Reload the page to get the current build, or deploy client and server together.",
    },
  ),
  handshakeRefused: errorTemplate<{ reason: string; message: string }>()({
    code: "TAE8103",
    title: "Realtime handshake refused",
    level: "error",
    what: (p) => `The server refused the realtime handshake (${p.reason}): ${p.message}`,
    why: () => "The Hello carried no valid Access Token and no Resume Token the server still knew.",
    fix: () => "Sign in again (game.net.auth.guest() or login), then reconnect.",
  }),
  roomRequestFailed: errorTemplate<{ request: string; reason: string; code: string }>()({
    code: "TAE8104",
    title: "Room request failed",
    level: "error",
    what: (p) =>
      `${p.request} failed: ${p.reason}${p.code === "" ? "" : ` (server code ${p.code})`}.`,
    why: () =>
      "The server refused the Room request (not found, full, Room limit, single-player mode, invalid Level, busy) or did not answer in time.",
    fix: (p) =>
      p.reason === "timeout"
        ? "Check the connection and retry."
        : "Read details.reason: join another Room, create a new one, or check the Level key.",
  }),
  resumeMissed: errorTemplate<{ roomId: string; graceMs: number }>()({
    code: "TAE8105",
    title: "Resume window missed",
    level: "warn",
    what: (p) =>
      `The connection came back after the ${p.graceMs} ms grace window; the Player left Room ${p.roomId}.`,
    why: () => "The server keeps a dropped Player only for the resume grace window.",
    fix: () => "Nothing to do: the engine rejoins the Room (or quick joins) automatically.",
  }),
  disconnected: errorTemplate<{ reason: string; code: string; message: string }>()({
    code: "TAE8106",
    title: "Disconnected by the server",
    level: "error",
    what: (p) =>
      `The server closed the connection (${p.reason}${p.code === "" ? "" : `, ${p.code}`})${
        p.message === "" ? "" : `: ${p.message}`
      }.`,
    why: () =>
      "The Player was kicked, or the same Account joined from another tab or device and replaced this connection.",
    fix: () => "Reconnect explicitly (RealtimeClient.connect()) if this tab should play again.",
  }),
  invalidMessage: errorTemplate<{ path: string; offset: number | null; reason: string }>()({
    code: "TAE8107",
    title: "Invalid protocol message",
    level: "error",
    what: (p) =>
      `Protocol message invalid${p.path === "" ? "" : ` at ${p.path}`}${
        p.offset === null ? "" : ` (byte ${p.offset})`
      }: ${p.reason}.`,
    why: () =>
      "A message did not match protocol/schema.ts (wrong type, value outside its limits, too large or too deep), or the bytes are not MessagePack.",
    fix: () =>
      "Run `deno task codegen` and rebuild both sides; if the server sent it, update the client to the server's build.",
  }),
  unknownReplicatedComponent: errorTemplate<{ name: string; known: readonly string[] }>()({
    code: "TAE8108",
    title: "Unknown replicated Component",
    level: "error",
    what: (p) => `"${p.name}" in multiplayer.replicate is not a registered Component.`,
    why: () => "Only registered Components can be encoded and sent to other clients.",
    fix: (p) =>
      `Register the Component (defineComponent in a Plugin) or fix the name. Known: ${
        p.known.slice(0, 12).join(", ")
      }${p.known.length > 12 ? ", …" : ""}.`,
  }),
  componentNotReplicable: errorTemplate<{ component: string; netId: number; reason: string }>()({
    code: "TAE8109",
    title: "Component cannot be replicated",
    level: "warn",
    what: (p) => `Component "${p.component}" of net id ${p.netId} was not sent: ${p.reason}.`,
    why: () =>
      "Replicated Components travel as blobs of at most Welcome.maxComponentBytes and must hold plain data.",
    fix: () =>
      "Keep the replicated data small and JSON-like (no undefined, functions or class instances), or stop replicating this Component.",
  }),
  noRemoteAppearance: errorTemplate<{ netId: number }>()({
    code: "TAE8110",
    title: "No way to show a remote Player Character",
    level: "warn",
    what: (p) =>
      `Net id ${p.netId} has no Prefab and there is no local Player Character to clone; it is shown as a bare transform.`,
    why: () =>
      "Remote copies are built from the Owner's reported Prefab, else from a clone of the local Player Character.",
    fix: () => "Set multiplayer.playerPrefab, or pass multiplayer.spawnRemote.",
  }),
  notConnected: errorTemplate<{ site: string; status: string }>()({
    code: "TAE8111",
    title: "Not connected",
    level: "error",
    what: (p) => `${p.site} needs a realtime connection; the status is "${p.status}".`,
    why: () => "Room requests and messages can only be sent over an open, welcomed connection.",
    fix: () => 'Await connect() first, or wait until game.room.status is "connected".',
  }),
  gameActionFailed: errorTemplate<
    { action: string; code: string; key: string; params: Readonly<Record<string, string>> }
  >()({
    code: "TAE8112",
    title: "Game Action failed",
    level: "error",
    what: (p) => `The Game Action ${p.action} failed on the server with ${p.code} (${p.key}).`,
    why: () =>
      "The server's Rule Handler (or the engine's checks before it) refused the request; the code and String Table key say why.",
    fix: () =>
      "Show the error to the Player with game.actions.localize(error); fix the request if the code names a precondition.",
  }),
  gameActionTimeout: errorTemplate<{ action: string; timeoutMs: number }>()({
    code: "TAE8113",
    title: "Game Action timed out",
    level: "error",
    what: (p) => `The Game Action ${p.action} got no result within ${p.timeoutMs} ms.`,
    why: () =>
      "The server answers every Game Action; no answer means a slow handler, a lost connection or an overloaded server.",
    fix: () => "Retry later, or pass a longer timeoutMs to callAction for slow actions.",
  }),
  gamePayloadInvalid: errorTemplate<{ payload: string; path: string; reason: string }>()({
    code: "TAE8114",
    title: "Game payload invalid",
    level: "error",
    what: (p) =>
      `The ${p.payload} payload is invalid${p.path === "" ? "" : ` at ${p.path}`}: ${p.reason}.`,
    why: () =>
      "Game payloads are encoded and decoded by the generated codec with the schema's limits on both sides.",
    fix: () =>
      "Send values within the schema's limits, and run the Game's codegen so client and server share one schema.",
  }),
  networkedEntityMissing: errorTemplate<{ stableId: string; netId: number }>()({
    code: "TAE8115",
    title: "Networked Entity missing",
    level: "warn",
    what: (p) =>
      `The server spawned Net Id ${p.netId} for Stable ID "${p.stableId}", but this World has no Entity with that Stable ID.`,
    why: () =>
      "Networked Level Entities are bound by Stable ID; the client's Level or Edit Layer differs from the server's.",
    fix: () => "Deploy client and server with the same Level documents, then reload.",
  }),
  editOpFailed: errorTemplate<{ worldId: string; seq: number; kind: string; reason: string }>()({
    code: "TAE8116",
    title: "Edit op failed",
    level: "warn",
    what: (p) =>
      `The ${p.kind} Edit op ${p.seq} of Game World "${p.worldId}" could not be applied: ${p.reason}.`,
    why: () =>
      "Edit ops name Prefabs and Stable IDs of the Game World; a missing Prefab or Entity leaves the op out.",
    fix: () => "Ship every Prefab the Game World places with the client (the Asset Manifest).",
  }),
  levelChangeFailed: errorTemplate<{ level: string; reason: string }>()({
    code: "TAE8117",
    title: "Level change failed",
    level: "error",
    what: (p) =>
      `The Room changed to Level ${p.level}, which this client could not load: ${p.reason}.`,
    why: () => "A Room plays one Level; a client that cannot load it leaves the Room.",
    fix: () => "Ship the Level with the client, and change Levels only to Levels every client has.",
  }),
  dataTableInvalid: errorTemplate<{ table: string; assetId: string; reason: string }>()({
    code: "TAE8118",
    title: "Data table invalid",
    level: "error",
    what: (p) => `The data table ${p.table} (${p.assetId}) cannot be used: ${p.reason}.`,
    why: () =>
      "A data table is a Data Document whose rows must match the row struct of the Game protocol.",
    fix: () =>
      "Fix the listed rows in content/tables/, or update the row struct in protocol/schema.ts and run the codegen.",
  }),
  criticalDataInvalid: errorTemplate<{ level: string; stepId: string; reason: string }>()({
    code: "TAE8119",
    title: "Critical Data not decodable",
    level: "error",
    what: (p) =>
      `Critical Data of Level ${p.level}${
        p.stepId === "" ? "" : `, step "${p.stepId}"`
      }, cannot be decoded: ${p.reason}.`,
    why: () =>
      "Each CriticalData output is a tagged payload whose sizes must match its fields (for example samples² heights); unknown tags need the Game protocol that defines them.",
    fix: () =>
      "Run the client and server of the same build, and register the Game's Critical Data types: game.room.realtime?.registerCriticalData(...) with the <Name>Descriptor exports of its game_protocol.g.ts (one per criticalData() of protocol/schema.ts).",
  }),
  criticalPreviewFailed: errorTemplate<{ level: string; reason: string }>()({
    code: "TAE8120",
    title: "Critical preview failed",
    level: "error",
    what: (p) => `The Level Recipe preview of ${p.level} failed: ${p.reason}.`,
    why: () =>
      "A preview is answered by CriticalParamsResult once the Room regenerated or refused it; it fails on a timeout, a refusal or when the Room is left.",
    fix: () =>
      "Stay in the Room, use an Account allowed to edit the Project, and check the server log for the refusal code.",
  }),
  chunkRequestRefused: errorTemplate<
    { chunk: string; detail: string; reason: string; code: string }
  >()({
    code: "TAE8121",
    title: "Chunk request refused",
    level: "warn",
    what: (p) =>
      `The server refused the ${p.detail} request for Chunk ${p.chunk}: ${p.reason} (${p.code}).`,
    why: () =>
      "The server checks every Chunk request against the Open World's bounds, the Player's Streaming Rings and the connection's queue (M13 §12.1); after outOfBounds or notOpenWorld the Chunk is not asked for again until the ring centre moves, after unavailable, queueFull or outOfRange it is asked for again after a back-off.",
    fix: () =>
      "Request only Chunks inside the bounds and rings OpenWorldInfo advertises, and keep fewer requests outstanding; outOfRange usually means the Player moved faster than the server saw.",
  }),
  editLayerGap: errorTemplate<{ chunk: string; lastSeq: number; seq: number }>()({
    code: "TAE8122",
    title: "Edit Layer gap",
    level: "warn",
    what: (p) =>
      `Chunk ${p.chunk} received edit op ${p.seq} after op ${p.lastSeq}; the op was dropped and the Chunk is requested again.`,
    why: () =>
      "Edit Layer ops of a Chunk apply strictly in sequence order (ADR 0089); a missing op would leave the client's terrain or Kit Pieces different from the server's.",
    fix: () =>
      "None needed: the client resyncs from its last applied seq. Frequent gaps point to a lost connection or a server bug.",
  }),
  engineVersionMismatch: errorTemplate<
    { clientEngineVersion: string; serverEngineVersion: string }
  >()({
    code: "TAE8123",
    title: "Engine version mismatch",
    level: "error",
    what: (p) =>
      `This client is engine version ${p.clientEngineVersion}; the server runs ${p.serverEngineVersion}.`,
    why: () =>
      "Client and server of a Game must come from the same engine release (ADR 0111); the server refused the Hello (TAE8978).",
    fix: () =>
      "Reload the page to get the matching client; when it persists, deploy client and server from one build.",
  }),
} as const;

/** Typed factories for every realtime error. */
export const realtimeErrors = defineErrors(realtimeErrorTemplates);
