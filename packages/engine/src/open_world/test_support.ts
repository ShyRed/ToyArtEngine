/**
 * Test support for the engine's Open World code (not exported): small stand-ins for the client
 * data classes stream C implements (`ChunkStreamer`, `FrameBudget`, `RealtimeChunks`, the
 * `chunkSummaries` and `editLayers` stores, `recenterTarget`), plus an Open World Level document
 * and a started headless Game wired to them through `useOpenWorldSources`.
 *
 * The stand-ins follow the contract (§5, §6.1, §7) without hysteresis or batching, so the engine's
 * own behaviour can be tested before (and independently of) the real classes.
 *
 * Internal module.
 *
 * @module
 */

import type { CriticalChunk, TerrainField } from "@toyart/core";
import { recipesOf } from "@toyart/procgen";
import type {
  ChunkEditLayer,
  ChunkSummaryData,
  ChunkWantInput,
  KitCellData,
  KnownChunk,
  OpenWorldInfoData,
} from "@toyart/net";
import type { ChunkKey, FloatingOriginOptions } from "@toyart/world";
import { createGame, type HeadlessGame } from "../../mod.ts";
import { useCriticalConnectivity } from "../critical/critical_runtime.ts";
import {
  createTestCriticalStore,
  TEST_RECIPE,
  testChunk,
  type TestCriticalStore,
  testRecipeDocument,
} from "../critical/critical_test_kit.ts";
import { memoryContent } from "../testing/memory_content.ts";
import type { OpenWorldLink, OpenWorldSources } from "./open_world_sources.ts";
import { TestBudget, testRecenterTarget, TestStreamer } from "./test_streaming_fakes.ts";

export { TestBudget, testRecenterTarget, TestStreamer };
import { useOpenWorldSources } from "./open_world_sources.ts";
import { loadOpenWorld } from "./open_world_code.ts";

/** `client.chunks` with logs of what was requested and released. */
export class TestLink implements OpenWorldLink {
  info: OpenWorldInfoData | null;
  readonly requests: ChunkWantInput[][] = [];
  readonly releases: ChunkKey[][] = [];
  readonly withheld = new Set<string>();
  outstanding = 0;

  constructor(info: OpenWorldInfoData | null = testOpenWorldInfo()) {
    this.info = info;
  }

  request(wants: readonly ChunkWantInput[]): void {
    this.requests.push(wants.map((want) => ({ ...want, key: { ...want.key } })));
  }

  /** Chunks passed to `retry` ("x,z"), in order. */
  readonly retried: string[] = [];

  retry(wants: readonly ChunkWantInput[]): void {
    for (const want of wants) {
      this.retried.push(`${want.key.x},${want.key.z}`);
      this.refused.delete(`${want.key.x},${want.key.z}`);
    }
    this.request(wants);
  }

  release(keys: readonly ChunkKey[]): void {
    this.releases.push(keys.map((key) => ({ ...key })));
  }

  known(_key: ChunkKey): KnownChunk | null {
    return null;
  }

  withhold(key: ChunkKey, on: boolean): void {
    if (on) this.withheld.add(`${key.x},${key.z}`);
    else this.withheld.delete(`${key.x},${key.z}`);
  }

  /** Chunks the test marks refused ("x,z"). */
  readonly refused = new Set<string>();
  flushes = 0;
  clears = 0;

  flush(): void {
    this.flushes++;
  }

  isRefused(key: ChunkKey): boolean {
    return this.refused.has(`${key.x},${key.z}`);
  }

  clearRefused(): void {
    this.clears++;
    this.refused.clear();
  }

  /** Every Chunk requested so far, "x,z:detail:priority". */
  requested(): string[] {
    return this.requests.flat().map((w) => `${w.key.x},${w.key.z}:${w.detail}:${w.priority}`);
  }
}

/** RoomJoined.openWorld of an unbounded Open World with the default rings. */
export function testOpenWorldInfo(): OpenWorldInfoData {
  return {
    homeChunkX: 0,
    homeChunkZ: 0,
    simulateRadius: 1,
    renderRadius: 3,
    lowDetailRadius: 6,
    bounded: false,
    minChunkX: 0,
    minChunkZ: 0,
    maxChunkX: 0,
    maxChunkZ: 0,
    requestSlack: 1,
    maxQueuedRequests: 32,
    editsPerSecond: 10,
    canEdit: true,
  };
}

/** `chunkSummaries` and `editLayers` as plain maps. */
export class TestChunkStores {
  readonly summaries = new Map<string, ChunkSummaryData>();
  readonly layers = new Map<string, ChunkEditLayer>();

  setSummary(summary: ChunkSummaryData): void {
    this.summaries.set(`${summary.key.x},${summary.key.z}`, summary);
  }

  /** Sets a layer with Kit cells (key "kit|cellMm|layerMm") and height deltas. */
  setLayer(
    key: ChunkKey,
    version: number,
    kitCells: ReadonlyMap<string, readonly KitCellData[]> = new Map(),
    heightDeltasMm: Int32Array | null = null,
  ): void {
    this.layers.set(`${key.x},${key.z}`, {
      key,
      lastSeq: version,
      compactedThrough: 0,
      opCount: version,
      heightDeltasMm,
      paintedMaterials: new Map(),
      kitCells,
      version,
    });
  }

  view(): Pick<OpenWorldSources, "summaries" | "editLayers"> {
    return {
      summaries: () => ({ get: (key) => this.summaries.get(`${key.x},${key.z}`) ?? null }),
      editLayers: () => ({
        get: (key) => this.layers.get(`${key.x},${key.z}`) ?? null,
        editedTerrain: (key, terrain) =>
          editedTerrain(this.layers.get(`${key.x},${key.z}`), terrain),
      }),
    };
  }
}

/** Adds a layer's deltas (mm) to every sample (5 × 5 test terrains use the first samples²). */
function editedTerrain(layer: ChunkEditLayer | undefined, terrain: TerrainField): TerrainField {
  const deltas = layer?.heightDeltasMm;
  if (deltas === null || deltas === undefined) return terrain;
  const heights = new Float32Array(terrain.heights.length);
  for (let i = 0; i < heights.length; i++) heights[i] = terrain.heights[i] + deltas[i] / 1000;
  return { ...terrain, heights };
}

/** The test Chunk's Critical Data at (x, z). */
export function openWorldChunk(x: number, z: number, revision = 1): CriticalChunk {
  return { ...testChunk(revision), level: "level.open-test", chunk: { x, z } };
}

/** An Open World Level (format v5) with the test Level Recipe. */
export function openWorldLevel(openWorld: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "level",
    formatVersion: 5,
    id: "level.open-test",
    name: "openTest",
    settings: {
      perspective: "full3d",
      recipe: { name: TEST_RECIPE, seed: 7, overrides: {} },
      openWorld,
    },
    componentVersions: {},
    entities: [],
  };
}

/** What {@link openWorldTestGame} returns. */
export interface OpenWorldTestRig {
  readonly game: HeadlessGame;
  readonly store: TestCriticalStore;
  readonly link: TestLink;
  readonly stores: TestChunkStores;
  readonly budget: TestBudget;
}

/** A started headless Game on the Open World test Level, in a fake Open World Room. */
export async function openWorldTestGame(
  options: {
    readonly openWorld?: Record<string, unknown>;
    readonly link?: TestLink | null;
    readonly floatingOrigin?: FloatingOriginOptions;
  } = {},
): Promise<OpenWorldTestRig> {
  const content = await memoryContent([openWorldLevel(options.openWorld)]);
  const game = createGame({
    headless: true,
    perspective: "full3d",
    assets: content.assets,
    floatingOrigin: options.floatingOrigin,
  });
  const store = createTestCriticalStore();
  const link = options.link === undefined ? new TestLink() : options.link;
  const stores = new TestChunkStores();
  const budget = new TestBudget();
  useCriticalConnectivity(game.world, () => (link === null ? "offline" : "inRoom"));
  useOpenWorldSources(game.world, {
    link: () => link,
    criticalData: () => store,
    ...stores.view(),
    createStreamer: (streamerOptions) => new TestStreamer(streamerOptions),
    createBudget: () => budget,
    recenterTarget: testRecenterTarget,
    loadBundle: () => null,
  });
  await game.start();
  recipesOf(game.world).register(testRecipeDocument(), "project");
  await game.loadLevel("level.open-test");
  await loadOpenWorld(); // a real Game loads it on the first Frame of an Open World Level
  return {
    game,
    store,
    link: link ?? new TestLink(null),
    stores,
    budget,
  };
}
