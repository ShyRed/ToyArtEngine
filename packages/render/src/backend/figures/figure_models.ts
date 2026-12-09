/**
 * Toy Figures in model slots (M21 contract §15.2): a slot whose `model.asset` is
 * `mesh.toy-figure` gets a {@link FigureHandle} instead of an Asset registry handle. The handle
 * reads the Entity's figure from the engine's `toyFigureModels` Resource: `loading` until the
 * figure is generated, then `ready` with a {@link FigureAsset}; a new figure version (a Quality
 * switch) bumps the handle version, so the slot rebuilds its instance like a hot reload.
 *
 * After the slot builds the instance, {@link FigureModels.attach} adds the Face Decal: a curved
 * grid skinned to `head` with the face material, excluded from toy materials and outline hulls.
 * Its atlas cell (a per-object value on the decal mesh) follows `toyFigureFace.expression` just
 * before the decal draws; figures with the same face share one face material (`face_materials.ts`).
 *
 * @module
 */

import type { AssetHandle, AssetStatus } from "@toyart/assets";
import type { EntityId, World } from "@toyart/core";
import { faceAtlasCell, type FaceExpression, faceSurfacePoint } from "@toyart/procgen";
import {
  TOY_FIGURE_MESH_ASSET,
  TOY_FIGURE_MODELS_RESOURCE,
  type ToyFigureModel,
  type ToyFigureModelSource,
} from "../../figures/toy_figure_models.ts";
import type { ModelInstance } from "../models/model_instance.ts";
import type { ThreeModule } from "../three_types.ts";
import { isSkinnedMesh, type ModelGeometry, type SkinnedMesh } from "../three_types_skinning.ts";
import { FaceAtlases } from "./face_atlas.ts";
import { FACE_CELL_KEY } from "./face_material.ts";
import { FaceMaterials } from "./face_materials.ts";
import { buildFigureAsset, type FigureAsset } from "./figure_mesh.ts";
import { figureThree } from "./figure_three.ts";

/** Face grid resolution (quads across, quads up). */
const FACE_GRID = [8, 6] as const;
/** The bone the Face Decal is skinned to. */
const FACE_BONE = "head";
/** Ink colour when the World has no style (or the slot is unknown). */
const FALLBACK_INK = "#2B2622";

/** The figure Entity's face state the decal reads. */
interface FaceEntity {
  readonly toyFigureFace?: { readonly expression: FaceExpression };
}

/** One drawn Face Decal. */
interface DrawnFace {
  /** Its shared face material's key (`FaceMaterials`). */
  readonly materialKey: string;
  readonly mesh: SkinnedMesh;
}

/** Handles and Face Decals of every Toy Figure slot of one render sync. */
export class FigureModels {
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #atlases: FaceAtlases;
  readonly #materials: FaceMaterials;
  readonly #handles = new Map<EntityId, FigureHandle>();
  readonly #faces = new Map<EntityId, DrawnFace>();
  #source: ToyFigureModelSource | null | undefined = undefined;

  constructor(three: ThreeModule, world: World) {
    this.#three = three;
    this.#world = world;
    this.#atlases = new FaceAtlases(three);
    this.#materials = new FaceMaterials(three, this.#atlases);
  }

  /** A figure handle for `assetId` `mesh.toy-figure`, else null (the slot uses the registry). */
  acquire(entity: { readonly id: EntityId }, assetId: string): AssetHandle<unknown> | null {
    if (assetId !== TOY_FIGURE_MESH_ASSET) return null;
    const handle = new FigureHandle(this, entity.id);
    this.#handles.set(entity.id, handle);
    return handle;
  }

  /** Adds the Face Decal to a freshly built figure instance (no-op for other instances). */
  attach(entity: { readonly id: EntityId } & FaceEntity, instance: ModelInstance): void {
    if (instance.assetId !== TOY_FIGURE_MESH_ASSET) return;
    this.#dropFace(entity.id);
    const model = this.model(entity.id);
    const skinned = instance.primitives.map((primitive) => primitive.mesh).find(isSkinnedMesh);
    if (model === undefined || skinned === undefined) return;
    const head = skinned.skeleton.bones.findIndex((bone) => bone.name === FACE_BONE);
    if (head < 0) return;
    const t = figureThree(this.#three);
    const face = this.#materials.acquire(model.faceAtlas, inkOf(model.faceColor));
    const mesh = new t.SkinnedMesh(faceGeometry(this.#three, model, head), face.material);
    mesh.name = "toy-figure-face";
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    (instance.root as unknown as { add(object: unknown): void }).add(mesh);
    mesh.bind(skinned.skeleton, skinned.bindMatrix);
    const userData = (mesh as unknown as { userData: Record<string, unknown> }).userData;
    userData[FACE_CELL_KEY] = faceAtlasCell(entity.toyFigureFace?.expression ?? "neutral");
    (mesh as unknown as { onBeforeRender: () => void }).onBeforeRender = () => {
      userData[FACE_CELL_KEY] = faceAtlasCell(entity.toyFigureFace?.expression ?? "neutral");
    };
    this.#faces.set(entity.id, { materialKey: face.key, mesh });
  }

  /** The Entity's generated figure, if any. */
  model(entity: EntityId): ToyFigureModel | undefined {
    return this.#modelSource()?.model(entity);
  }

  /** The asset of a handle's current figure (built once per figure version). */
  assetOf(handle: FigureHandle, model: ToyFigureModel): FigureAsset {
    if (handle.asset !== null && handle.assetVersion === model.version) return handle.asset;
    handle.asset?.dispose();
    handle.asset = buildFigureAsset(this.#three, model);
    handle.assetVersion = model.version;
    return handle.asset;
  }

  /** A handle was released: free its asset and Face Decal. */
  released(handle: FigureHandle): void {
    handle.asset?.dispose();
    handle.asset = null;
    if (this.#handles.get(handle.entity) === handle) {
      this.#handles.delete(handle.entity);
      this.#dropFace(handle.entity);
    }
  }

  /** Face atlas textures alive (tests, stats). */
  get atlasCount(): number {
    return this.#atlases.size;
  }

  /** Face materials alive, one per (atlas, ink) drawn (tests, stats). */
  get faceMaterialCount(): number {
    return this.#materials.size;
  }

  /** Frees every Face Decal and atlas. */
  dispose(): void {
    for (const id of [...this.#faces.keys()]) this.#dropFace(id);
    for (const handle of [...this.#handles.values()]) handle.release();
    this.#materials.dispose();
    this.#atlases.dispose();
  }

  #dropFace(id: EntityId): void {
    const drawn = this.#faces.get(id);
    if (drawn === undefined) return;
    this.#faces.delete(id);
    drawn.mesh.removeFromParent();
    drawn.mesh.geometry.dispose();
    this.#materials.release(drawn.materialKey);
  }

  #modelSource(): ToyFigureModelSource | null {
    if (this.#source === undefined) {
      const has = this.#world.registry.resources().some((resource) =>
        resource.name === TOY_FIGURE_MODELS_RESOURCE
      );
      this.#source = has ? this.#world.resource(TOY_FIGURE_MODELS_RESOURCE) : null;
    }
    return this.#source;
  }
}

/** The face ink: the model's hex (the glue resolved its Palette Slot), else the fallback ink. */
function inkOf(faceColor: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(faceColor) ? faceColor : FALLBACK_INK;
}

/** The asset handle of one Toy Figure slot (see the module doc). */
export class FigureHandle implements AssetHandle<unknown> {
  readonly id = TOY_FIGURE_MESH_ASSET;
  readonly type = "mesh" as const;
  readonly error = undefined;
  readonly ready: Promise<unknown> = Promise.resolve(undefined);
  readonly entity: EntityId;
  asset: FigureAsset | null = null;
  assetVersion = -1;
  readonly #models: FigureModels;
  #released = false;

  constructor(models: FigureModels, entity: EntityId) {
    this.#models = models;
    this.entity = entity;
  }

  get status(): AssetStatus {
    if (this.#released) return "released";
    return this.#models.model(this.entity) === undefined ? "loading" : "ready";
  }

  get value(): FigureAsset | undefined {
    if (this.#released) return undefined;
    const model = this.#models.model(this.entity);
    return model === undefined ? undefined : this.#models.assetOf(this, model);
  }

  get version(): number {
    return this.#models.model(this.entity)?.version ?? 0;
  }

  release(): void {
    if (this.#released) return;
    this.#released = true;
    this.#models.released(this);
  }
}

/** The Face Decal grid wrapped onto the head, fully skinned to bone `head`. */
function faceGeometry(three: ThreeModule, model: ToyFigureModel, head: number): ModelGeometry {
  const t = figureThree(three);
  const [columns, rows] = FACE_GRID;
  const count = (columns + 1) * (rows + 1);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const point = new Float64Array(6);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const k = j * (columns + 1) + i;
      const u = i / columns, v = j / rows;
      faceSurfacePoint(model.figure.faceQuad, u, v, point);
      positions.set([point[0], point[1], point[2]], k * 3);
      normals.set([point[3], point[4], point[5]], k * 3);
      uvs.set([u, v], k * 2);
      skinIndex[k * 4] = head;
      skinWeight[k * 4] = 1;
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i, b = a + 1, c = a + columns + 1, d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  const geometry = new t.BufferGeometry() as unknown as ModelGeometry;
  geometry.setAttribute("position", new t.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new t.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new t.BufferAttribute(uvs, 2));
  geometry.setAttribute("skinIndex", new t.BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new t.BufferAttribute(skinWeight, 4));
  geometry.setIndex(new t.BufferAttribute(Uint32Array.from(indices), 1));
  return geometry;
}
