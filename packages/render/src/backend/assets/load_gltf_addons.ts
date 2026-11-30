/**
 * The only file that imports the three.js glTF addons (M04 §12.2, §17.7): `GLTFLoader`,
 * `MeshoptDecoder`, `DRACOLoader` (with three's glTF-only decoder `DRACO_GLTF_CONFIG`), `KTX2Loader`
 * and `SkeletonUtils`, each through one dynamic `import()` on first use. Vite emits every addon (and
 * the decoders' `new URL(…, import.meta.url)` files) as lazy chunks, so nothing here reaches the
 * entry chunk, and the Draco WASM is fetched only when a Draco GLB loads. No option, no app file,
 * no `?url` import.
 *
 * A file's `extensionsUsed` decides which decoders it gets: `EXT_meshopt_compression` → Meshopt,
 * `KHR_draco_mesh_compression` → Draco, `KHR_texture_basisu` → KTX2 (needs the renderer for
 * `detectSupport`, called once; its Basis transcoder is the engine's vendored build).
 *
 * @module
 */

import type { Gltf } from "../three_types_skinning.ts";
import { basisTranscoderUrl } from "./basis_transcoder_files.ts";
import { gltfExtensionsUsed } from "./glb_extensions.ts";

/** The extension names that need a decoder. */
export const MESHOPT_EXTENSION = "EXT_meshopt_compression";
export const DRACO_EXTENSION = "KHR_draco_mesh_compression";
export const BASISU_EXTENSION = "KHR_texture_basisu";

/** `GLTFLoader` (the members the mesh loader uses). */
export interface GltfLoader {
  setMeshoptDecoder(decoder: unknown): this;
  setDRACOLoader(loader: unknown): this;
  setKTX2Loader(loader: unknown): this;
  parseAsync(data: ArrayBuffer, path: string): Promise<Gltf>;
}

/** `DRACOLoader` (the members used). */
export interface DracoLoader {
  setDecoderPath(path: string | { readonly js: string; readonly wasm: string }): this;
}

/** `KTX2Loader` (the members used). */
export interface Ktx2Loader {
  detectSupport(renderer: unknown): this;
  parse(
    buffer: ArrayBuffer,
    onLoad: (texture: unknown) => void,
    onError: (e: unknown) => void,
  ): void;
}

/** `LoadingManager` (the member used). */
export interface LoadingManagerLike {
  setURLModifier(modifier: (url: string) => string): this;
}

/** One dynamic import per addon (a test seam: tests pass recording fakes). */
export interface GltfAddonImports {
  gltfLoader(): Promise<{ readonly GLTFLoader: new () => GltfLoader }>;
  meshoptDecoder(): Promise<{ readonly MeshoptDecoder: { readonly ready: Promise<void> } }>;
  dracoLoader(): Promise<{
    readonly DRACOLoader: new () => DracoLoader;
    readonly DRACO_GLTF_CONFIG: { readonly js: string; readonly wasm: string };
  }>;
  /** `KTX2Loader` and the `LoadingManager` that sends its transcoder requests to the vendored build. */
  ktx2Loader(): Promise<{
    readonly KTX2Loader: new (manager?: unknown) => Ktx2Loader;
    readonly LoadingManager: new () => LoadingManagerLike;
  }>;
  skeletonUtils(): Promise<{ readonly clone: (source: object) => unknown }>;
}

/** The real addons of three 0.187. */
export const THREE_GLTF_ADDON_IMPORTS: GltfAddonImports = {
  gltfLoader: () =>
    import("three/addons/loaders/GLTFLoader.js") as unknown as ReturnType<
      GltfAddonImports["gltfLoader"]
    >,
  meshoptDecoder: () =>
    import("three/addons/libs/meshopt_decoder.module.js") as unknown as ReturnType<
      GltfAddonImports["meshoptDecoder"]
    >,
  dracoLoader: () =>
    import("three/addons/loaders/DRACOLoader.js") as unknown as ReturnType<
      GltfAddonImports["dracoLoader"]
    >,
  ktx2Loader: async () => {
    const [{ KTX2Loader }, { LoadingManager }] = await Promise.all([
      import("three/addons/loaders/KTX2Loader.js"),
      import("three/webgpu"),
    ]);
    return { KTX2Loader, LoadingManager } as unknown as Awaited<
      ReturnType<GltfAddonImports["ktx2Loader"]>
    >;
  },
  skeletonUtils: () =>
    import("three/addons/utils/SkeletonUtils.js") as unknown as ReturnType<
      GltfAddonImports["skeletonUtils"]
    >,
};

/** Lazily imported glTF addons of one backend (see the module doc). */
export class GltfAddons {
  readonly #imports: GltfAddonImports;
  #meshopt: Promise<unknown> | null = null;
  #draco: Promise<DracoLoader> | null = null;
  #ktx2: Promise<Ktx2Loader> | null = null;
  #clone: Promise<(source: object) => unknown> | null = null;

  constructor(imports: GltfAddonImports = THREE_GLTF_ADDON_IMPORTS) {
    this.#imports = imports;
  }

  /** Parses a GLB with the decoders its `extensionsUsed` needs (`renderer` only for KTX2). */
  async parse(bytes: ArrayBuffer, renderer: unknown): Promise<Gltf> {
    const used = gltfExtensionsUsed(bytes);
    const { GLTFLoader } = await this.#imports.gltfLoader();
    const loader = new GLTFLoader();
    if (used.includes(MESHOPT_EXTENSION)) loader.setMeshoptDecoder(await this.#meshoptDecoder());
    if (used.includes(DRACO_EXTENSION)) loader.setDRACOLoader(await this.#dracoLoader());
    if (used.includes(BASISU_EXTENSION)) loader.setKTX2Loader(await this.ktx2Loader(renderer));
    return await loader.parseAsync(bytes, "");
  }

  /**
   * The KTX2 loader, created and given `detectSupport(renderer)` once. Its transcoder is the
   * engine's build without runtime code generation (`basis_transcoder_files.ts`), so KTX2 works
   * under the Game server's Content-Security-Policy.
   */
  ktx2Loader(renderer: unknown): Promise<Ktx2Loader> {
    this.#ktx2 ??= this.#imports.ktx2Loader().then(({ KTX2Loader, LoadingManager }) => {
      const manager = new LoadingManager().setURLModifier(basisTranscoderUrl);
      return new KTX2Loader(manager).detectSupport(renderer);
    });
    return this.#ktx2;
  }

  /** `SkeletonUtils.clone` (fresh bones, shared geometry; one per skinned model instance). */
  skeletonClone(): Promise<(source: object) => unknown> {
    this.#clone ??= this.#imports.skeletonUtils().then((module) => module.clone);
    return this.#clone;
  }

  #meshoptDecoder(): Promise<unknown> {
    this.#meshopt ??= this.#imports.meshoptDecoder().then(async ({ MeshoptDecoder }) => {
      await MeshoptDecoder.ready;
      return MeshoptDecoder;
    });
    return this.#meshopt;
  }

  #dracoLoader(): Promise<DracoLoader> {
    this.#draco ??= this.#imports.dracoLoader().then(({ DRACOLoader, DRACO_GLTF_CONFIG }) =>
      new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG)
    );
    return this.#draco;
  }
}
