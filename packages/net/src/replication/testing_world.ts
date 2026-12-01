/**
 * Test support for the replication tests (not shipped API, not exported): a headless Simulation
 * with the assets and world Plugins over an in-memory manifest holding a Player Character Prefab
 * and (M10) a networked crate Prefab, the real physics Component definitions (registered without
 * the physics Plugin, so no Rapier), stand-ins for `playerInput` and a Game Component `toyBadge`,
 * the `netSchema` Plugin (`networked`, `editPlaced`) and the `net` Plugin.
 *
 * @module
 */

import { createAssetsPlugin } from "@toyart/assets";
import type { AssetManifestDocument, AssetSource } from "@toyart/assets";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  field,
  type Plugin,
  type Quat,
  type Simulation,
  type Vec3,
  type World,
} from "@toyart/core";
import {
  CharacterController,
  CharacterIntent,
  CharacterState,
  Collider,
  RigidBody,
} from "@toyart/physics";
import { createWorldPlugin } from "@toyart/world";
import type { EntitySpawn, EntityUpdate, NetTransform, Snapshot } from "../generated/protocol.g.ts";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { encodeValue } from "../wire/value_codec.ts";
import { quantizePosition, quantizeRotation } from "./quantize.ts";
import { netSchemaPlugin, Networked } from "./networked_component.ts";
import { createReplicationPlugin } from "./replication_plugin.ts";
import type { ReplicationOptions } from "./replication_types.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
import { FakeRealtimeClient } from "./testing_fake_client.ts";

/** Stand-in for the engine's `playerInput` marker (the engine package is not imported here). */
export const TestPlayerInput = defineComponent("playerInput", {
  doc: "Test stand-in: marks the local Player Character.",
  fields: {},
});

/** A Game Component replicated as an opaque blob (like the sandbox's `toyBadge`). */
export const TestToyBadge = defineComponent("toyBadge", {
  doc: "Test Game Component: a short label and a hue.",
  fields: {
    label: field.string({ maxLength: 16 }),
    hue: field.number({ min: 0, max: 360 }),
    friend: field.entity({ doc: "Another Entity (references travel as Stable IDs)." }),
  },
});

/** The Prefab of the test Player Character. */
export const HERO_PREFAB = "prefab.test-hero";
/** M10: a dynamic networked crate (not preloaded unless a test asks). */
export const CRATE_PREFAB = "prefab.test-crate";
/** The Level key the tests run in. */
export const TEST_LEVEL = "level.test";

const testComponentsPlugin: Plugin = definePlugin({
  name: "replicationTest",
  doc: "Physics Component definitions (no Rapier) and test Components for the replication tests.",
  components: [
    RigidBody,
    Collider,
    CharacterController,
    CharacterState,
    CharacterIntent,
    TestPlayerInput,
    TestToyBadge,
  ],
});

/** The hero Prefab document. */
function heroPrefab(): Record<string, unknown> {
  return {
    type: "prefab",
    formatVersion: 1,
    id: HERO_PREFAB,
    componentVersions: {
      transform: 1,
      characterController: CharacterController.version,
      playerInput: TestPlayerInput.version,
    },
    doc: "Test Player Character.",
    entities: [{
      id: "root",
      transform: {},
      characterController: { height: 1.6, radius: 0.4, layer: "player" },
      playerInput: {},
    }],
  };
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return `sha256-${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The crate Prefab document (M10): a dynamic networked box. */
function cratePrefab(): Record<string, unknown> {
  return {
    type: "prefab",
    formatVersion: 1,
    id: CRATE_PREFAB,
    componentVersions: { transform: 1, rigidBody: RigidBody.version, networked: Networked.version },
    doc: "Test crate.",
    entities: [{
      id: "root",
      transform: {},
      rigidBody: { kind: "dynamic" },
      networked: { transferable: true, persist: true },
    }],
  };
}

/** In-memory assets: the hero and crate Prefabs. */
async function testAssets(): Promise<{ manifest: AssetManifestDocument; source: AssetSource }> {
  const files = new Map<string, Uint8Array>();
  const assets: Record<string, unknown> = {};
  for (
    const [id, document] of [[HERO_PREFAB, heroPrefab()], [CRATE_PREFAB, cratePrefab()]] as const
  ) {
    const bytes = new TextEncoder().encode(JSON.stringify(document));
    const file = `${id.replace(".", "-")}.json`;
    files.set(file, bytes);
    assets[id] = {
      type: "prefab",
      file,
      hash: await sha256(bytes),
      size: bytes.byteLength,
      deps: [],
    };
  }
  const manifest = {
    type: "assetManifest",
    formatVersion: 1,
    importer: 1,
    assets,
  } as unknown as AssetManifestDocument;
  return {
    manifest,
    source: {
      description: "memory",
      fetch: (name: string) => {
        const bytes = files.get(name);
        if (bytes === undefined) return Promise.reject(new Error(`no file ${name}`));
        return Promise.resolve(bytes.slice().buffer as ArrayBuffer);
      },
    },
  };
}

/** One headless test Game: Simulation, its realtime client, the Level key it reports. */
export interface ReplicationTestGame<Client extends RealtimeClient = FakeRealtimeClient> {
  readonly simulation: Simulation;
  readonly world: World;
  readonly client: Client;
  /** The current Level key `currentLevel` returns; tests change it. */
  level: string;
  dispose(): void;
}

/** Options of {@link createReplicationTestGame}. */
export interface ReplicationTestGameOptions {
  readonly replication?: Partial<Omit<ReplicationOptions, "client">>;
  /** Preload the hero Prefab (default true). */
  readonly preloadHero?: boolean;
  /** Tick rate (default 60). */
  readonly tickRate?: number;
  /** More Component definitions to register (for example large Game Components). */
  readonly components?: Plugin["components"];
}

/** A started headless Simulation with the `net` Plugin over a {@link FakeRealtimeClient}. */
export function createReplicationTestGame(
  options: ReplicationTestGameOptions = {},
): Promise<ReplicationTestGame> {
  return createReplicationTestGameWith(new FakeRealtimeClient(), options);
}

/**
 * A started headless Simulation with the `net` Plugin over a given realtime client (for example a
 * real client of the fake realtime server, `src/testing/fake_realtime_rig.ts`).
 */
export async function createReplicationTestGameWith<Client extends RealtimeClient>(
  client: Client,
  options: ReplicationTestGameOptions = {},
): Promise<ReplicationTestGame<Client>> {
  const holder = { level: TEST_LEVEL };
  const assets = await testAssets();
  const simulation = createSimulation({
    tickRate: options.tickRate ?? 60,
    plugins: [
      createAssetsPlugin({ ...assets, verifyHashes: true }),
      createWorldPlugin(),
      netSchemaPlugin,
      testComponentsPlugin,
      ...(options.components === undefined ? [] : [definePlugin({
        name: "replicationTestExtra",
        doc: "Extra Component definitions of one replication test.",
        components: options.components,
      })]),
      createReplicationPlugin({
        client,
        replicate: ["characterState", "toyBadge"],
        findPlayerCharacter: findTestPlayer,
        currentLevel: () => holder.level,
        ...options.replication,
      }),
    ],
  });
  await simulation.load();
  if (options.preloadHero ?? true) {
    await simulation.world.resource("assets").preload([HERO_PREFAB]);
    if (!simulation.world.resource("prefabs").has(HERO_PREFAB)) {
      throw new Error(`the test Prefab ${HERO_PREFAB} did not load`);
    }
  }
  return {
    simulation,
    world: simulation.world,
    client,
    get level() {
      return holder.level;
    },
    set level(value: string) {
      holder.level = value;
    },
    dispose: () => simulation.dispose(),
  };
}

/** The first Entity with `playerInput` and `transform` (what the engine's default does). */
export function findTestPlayer(world: World): EntityId | null {
  for (const entity of world.entities) {
    const bag = entity as unknown as Record<string, unknown>;
    if (bag.playerInput !== undefined && bag.transform !== undefined) return entity.id;
  }
  return null;
}

/** Spawns a local Player Character (outside phases) at `x`. */
export function spawnLocalPlayer(world: World, x = 0): EntityId {
  return world.spawn(
    {
      transform: { position: { x, y: 1, z: 0 } },
      characterController: { height: 1.8, radius: 0.35, layer: "player" },
      characterState: {},
      playerInput: {},
      toyBadge: { label: "me", hue: 120 },
    } as never,
  ).id;
}

/**
 * M10: spawns a networked Level Entity (outside phases) with the Stable ID `uid`: a dynamic body
 * at `x`, `networked` with the given settings.
 */
export function spawnNetworked(
  world: World,
  uid: string,
  x = 0,
  networked: Record<string, unknown> = { transferable: true },
): EntityId {
  return world.spawn(
    {
      uid: { value: uid },
      transform: { position: { x, y: 0.5, z: 0 } },
      rigidBody: { kind: "dynamic" },
      networked,
    } as never,
  ).id;
}

/** A Snapshot with defaults for every field not given. */
export function testSnapshot(fields: Partial<Snapshot> = {}): Snapshot {
  return {
    serverTick: 1,
    serverTimeMs: 1000,
    full: false,
    players: 2,
    componentNames: [],
    spawns: [],
    updates: [],
    despawns: [],
    ...fields,
  };
}

/** A quantized transform at a World Position (identity rotation unless given). */
export function netTransformAt(
  position: Vec3,
  rotation: Quat = { x: 0, y: 0, z: 0, w: 1 },
  chunkSizeMeters = 64,
): NetTransform {
  const out: NetTransform = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  quantizePosition(position, chunkSizeMeters, out);
  out.rotation = quantizeRotation(rotation);
  return out;
}

/** An EntitySpawn of a remote Player Character. */
export function testSpawn(fields: Partial<EntitySpawn> & { readonly netId: number }): EntitySpawn {
  return {
    ownerPlayerId: 2,
    prefab: "",
    level: TEST_LEVEL,
    transform: netTransformAt({ x: 0, y: 1, z: 0 }),
    velocity: { x: 0, y: 0, z: 0 },
    components: [],
    stableId: "",
    ...fields,
  };
}

/** An EntityUpdate with only the given fields. */
export function testUpdate(
  fields: Partial<EntityUpdate> & { readonly netId: number },
): EntityUpdate {
  return {
    transform: null,
    velocity: null,
    level: null,
    components: [],
    removedComponents: [],
    owner: null,
    ...fields,
  };
}

/** MessagePack bytes of a plain value (a Component blob in document form). */
export function blobBytes(value: unknown): Uint8Array {
  const writer = new MessagePackWriter();
  encodeValue(value, writer);
  return writer.toBytes();
}

/** The Entity's Components by name (untyped). */
export function componentsOf(world: World, id: EntityId | null): Record<string, unknown> {
  const entity = id === null ? undefined : world.get(id);
  if (entity === undefined) throw new Error(`no live Entity ${id}`);
  return entity as unknown as Record<string, unknown>;
}
