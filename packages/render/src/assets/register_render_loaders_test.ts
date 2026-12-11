/**
 * Render's Asset loaders (AST-03, AST-04, M04 §12.2): registering them imports no addon; the first
 * acquire of a mesh imports `GLTFLoader` and only the decoders the file's `extensionsUsed` needs;
 * the Draco loader gets three's glTF-only decoder `DRACO_GLTF_CONFIG`; and a Renderer before start
 * gives loaders that fail with TAE7003 instead of throwing at registration.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { createAssetRegistry } from "@toyart/assets";
import { captureLogs } from "@toyart/core";
import { type GltfAddonImports, GltfAddons } from "../backend/assets/load_gltf_addons.ts";
import { three } from "../backend/models/model_test_kit.ts";
import type { Renderer } from "../renderer.ts";
import {
  registerRenderAssetLoaders,
  registerRenderLoadersWith,
} from "./register_render_loaders.ts";

/** A minimal GLB whose JSON chunk declares `extensionsUsed`. */
function glb(extensionsUsed: readonly string[]): Uint8Array {
  let json = JSON.stringify({ asset: { version: "2.0" }, extensionsUsed });
  while (json.length % 4 !== 0) json += " ";
  const body = new TextEncoder().encode(json);
  const bytes = new Uint8Array(20 + body.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, body.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(body, 20);
  return bytes;
}

function recordingImports() {
  const imported: string[] = [];
  const decoderPaths: unknown[] = [];
  const config = { js: "draco_wasm_wrapper.js", wasm: "draco_decoder.wasm" };
  const imports: GltfAddonImports = {
    gltfLoader: () => {
      imported.push("GLTFLoader");
      return Promise.resolve({
        GLTFLoader: class {
          setMeshoptDecoder() {
            return this;
          }
          setDRACOLoader() {
            return this;
          }
          setKTX2Loader() {
            return this;
          }
          parseAsync() {
            const scene = new three.Group();
            return Promise.resolve({ scene, animations: [], parser: { associations: new Map() } });
          }
        },
      }) as never;
    },
    meshoptDecoder: () => {
      imported.push("MeshoptDecoder");
      return Promise.resolve({ MeshoptDecoder: { ready: Promise.resolve() } });
    },
    dracoLoader: () => {
      imported.push("DRACOLoader");
      return Promise.resolve({
        DRACOLoader: class {
          setDecoderPath(path: unknown) {
            decoderPaths.push(path);
            return this;
          }
        },
        DRACO_GLTF_CONFIG: config,
      });
    },
    ktx2Loader: () => {
      imported.push("KTX2Loader");
      return Promise.resolve({ KTX2Loader: class {} }) as never;
    },
    skeletonUtils: () => {
      imported.push("SkeletonUtils");
      return Promise.resolve({ clone: (source: object) => source });
    },
  };
  return { imports, imported, decoderPaths, config };
}

function registryWith(files: Record<string, Uint8Array>) {
  const assets: Record<string, unknown> = {};
  for (const [id, bytes] of Object.entries(files)) {
    assets[id] = {
      type: id.split(".")[0],
      file: `imported/${id}.glb`,
      hash: `sha256-${"0".repeat(64)}`,
      size: bytes.length,
      deps: [],
    };
  }
  return createAssetRegistry({
    manifest: { type: "assetManifest", formatVersion: 1, importer: 1, assets } as never,
    verifyHashes: false,
    source: {
      description: "memory",
      fetch: (file: string) => {
        const id = file.slice("imported/".length, -".glb".length);
        return Promise.resolve(files[id].slice().buffer as ArrayBuffer);
      },
    },
  });
}

Deno.test("registering imports nothing; a Draco mesh imports GLTFLoader + DRACOLoader with DRACO_GLTF_CONFIG", async () => {
  const { imports, imported, decoderPaths, config } = recordingImports();
  const assets = registryWith({ "mesh.prop-draco-crate": glb(["KHR_draco_mesh_compression"]) });
  registerRenderLoadersWith(assets, () => ({ three, renderer: null }), new GltfAddons(imports));
  assertEquals(imported, [], "lazy: no addon module evaluated before the first acquire");
  const handle = assets.acquire("mesh.prop-draco-crate");
  await handle.ready;
  assertEquals(handle.status, "ready");
  assertEquals(imported, ["GLTFLoader", "DRACOLoader"]);
  assertEquals(decoderPaths.length, 1);
  assertStrictEquals(decoderPaths[0], config, "three's glTF-only Draco decoder");
  handle.release();
});

Deno.test("a Meshopt mesh imports the Meshopt decoder and not Draco", async () => {
  const { imports, imported } = recordingImports();
  const assets = registryWith({ "mesh.toy": glb(["EXT_meshopt_compression"]) });
  registerRenderLoadersWith(assets, () => ({ three, renderer: null }), new GltfAddons(imports));
  await assets.acquire("mesh.toy").ready;
  assertEquals(imported, ["GLTFLoader", "MeshoptDecoder"]);
});

Deno.test("loaders of a Renderer before start fail their loads with TAE7003", async () => {
  const assets = registryWith({ "mesh.toy": glb([]) });
  const logs = captureLogs();
  registerRenderAssetLoaders(assets, { backendInstance: null } as unknown as Renderer);
  assertEquals(assets.stats().loaders.includes("mesh"), true);
  assertEquals(assets.stats().loaders.includes("texture"), true);
  const handle = assets.acquire("mesh.toy");
  await handle.ready.catch(() => {});
  assertEquals(handle.status, "failed");
  assert(handle.error?.code === "TAE7003", handle.error?.code);
  logs.dispose();
});

Deno.test("the loader code loads once, with the first load (M22 §2.3); dispose before a load is a no-op", async () => {
  const assets = registryWith({ "mesh.a": glb([]), "mesh.b": glb([]) });
  const registered: { type: string; dispose(value: unknown): void }[] = [];
  const register = assets.registerLoader.bind(assets);
  assets.registerLoader = (loader) => {
    registered.push(loader as never);
    register(loader);
  };
  const { imports, imported } = recordingImports();
  registerRenderLoadersWith(assets, () => ({ three, renderer: null }), new GltfAddons(imports));
  assertEquals(registered.map((loader) => loader.type), ["mesh", "texture"]);
  registered[0].dispose({});
  const [a, b] = [assets.acquire("mesh.a"), assets.acquire("mesh.b")];
  await Promise.all([a.ready, b.ready]);
  assertEquals([a.status, b.status], ["ready", "ready"]);
  assertEquals([...new Set(imported)], ["GLTFLoader"]);
  a.release();
  b.release();
});
