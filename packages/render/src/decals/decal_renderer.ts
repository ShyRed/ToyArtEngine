/**
 * The decal renderer (M16 contract §16, REN-16), loaded by `import()` on the first decal Entity
 * (`backend/decal_hook.ts`). One mesh per `transform` + `decal` Entity:
 *
 * 1. The texture Asset is acquired; a failed load logs TAE2017 once per Asset (the decal is not
 *    drawn but still ages and despawns). An empty `texture` (the default, as the editor's Add
 *    Component creates it) is no Asset: nothing is acquired or logged and nothing is drawn until a
 *    texture is set.
 * 2. Once it is ready, the mesh is built **once** with the decal-geometry method
 *    (`decal_geometry.ts`) against the static and terrain meshes the box overlaps
 *    (`decal_targets.ts`), in box space, with the toon decal material (`decal_material.ts`). A box
 *    that finds no surface yet (content still streaming) retries a few times. A changed `texture`,
 *    `size` or `color`, or a Quality switch of the toy material class (lite/full), rebuilds it.
 * 3. Every Frame (allocation-free while nothing changes): the lifecycle (`decal_lifecycle.ts`)
 *    ages decals and applies the Quality's {@link DECAL_LIMITS}; the mesh is placed at the
 *    Entity's World Position minus the Floating Origin with its rotation, its opacity uniform is
 *    `decal.opacity × fade`, and `renderOrder` follows `order`. A finished fade despawns the Entity
 *    (a Frame-phase command; the query hook then frees the mesh).
 *
 * @module
 */

import type { AssetHandle, AssetRegistry } from "@toyart/assets";
import {
  type EntityId,
  type EntityWith,
  getLogger,
  type Unsubscribe,
  type Vec3,
  type World,
} from "@toyart/core";
import type { QualityLevel } from "../quality.ts";
import type { Material, Mesh, Scene, Texture, ThreeModule } from "../backend/three_types.ts";
import { DECAL_LIMITS } from "./decal_component.ts";
import { decalErrors } from "./decal_errors.ts";
import type { DecalGeometryBuilder, DecalGeometryData } from "./decal_types.ts";
import { tagRenderPass } from "../backend/passes/render_pass_tags.ts";
import { type DecalLife, DecalLifecycle, type DecalLifeSubject } from "./decal_lifecycle.ts";
import {
  DECAL_RENDER_ORDER,
  type DecalMaterialFactory,
  type DecalMaterialHandle,
  type DecalToyMaterials,
} from "./decal_material.ts";

export type { DecalToyMaterials } from "./decal_material.ts";
import { collectDecalSources, type DecalTargetObject } from "./decal_targets.ts";

/** Frames between two builds of a box that found no surface (TUNED). */
export const DECAL_RETRY_FRAMES = 30;
/** Builds of a box that found no surface before it stops trying (TUNED). */
export const DECAL_MAX_BUILDS = 5;

/** A `transform` + `decal` Entity. */
export type DecalEntity = EntityWith<"transform" | "decal">;

/** What {@link DecalRenderer} draws with. */
export interface DecalRendererOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly materials: DecalToyMaterials;
  readonly createMaterial: DecalMaterialFactory;
  /** `buildDecalGeometry` (loaded by `import()` with the renderer). */
  readonly buildGeometry: DecalGeometryBuilder;
  /** The current toy material class (Quality Preset). */
  readonly materialClass: () => "lite" | "full";
  /** Test seam: where textures are acquired (default: the World's `assets` Resource). */
  readonly assets?: Pick<AssetRegistry, "acquire">;
}

/** `none`: no texture set; `empty`: the box found no surface yet. */
type SlotState = "none" | "loading" | "build" | "built" | "empty" | "failed";

/** Derived render state of one decal. */
interface DecalSlot {
  readonly entity: DecalEntity;
  readonly life: DecalLife;
  state: SlotState;
  handle: AssetHandle<unknown> | null;
  mesh: Mesh | null;
  material: DecalMaterialHandle | null;
  toyMaterial: Material | null;
  /** What the mesh was built from (change detection). */
  texture: string;
  color: string;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  /** The toy material class the material was built with (a Quality switch rebuilds it). */
  materialClass: "lite" | "full";
  builds: number;
  /** Frames to wait before the next build of an empty box. */
  wait: number;
}

const log = getLogger("render");

/** The decals of one backend (see the module doc). */
export class DecalRenderer {
  readonly #options: DecalRendererOptions;
  readonly #slots = new Map<EntityId, DecalSlot>();
  /** The values of `#slots`, walked every Frame. */
  readonly #list: DecalSlot[] = [];
  readonly #lifecycle = new DecalLifecycle();
  readonly #warned = new Set<string>();
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #despawn = (subject: DecalLifeSubject): void => {
    const entity = this.#options.world.get(subject.id);
    if (entity !== undefined) this.#options.world.despawn(entity);
  };
  #assets: Pick<AssetRegistry, "acquire"> | null | undefined = undefined;

  constructor(options: DecalRendererOptions) {
    this.#options = options;
  }

  /** Decals tracked (drawn or waiting for their texture). */
  get count(): number {
    return this.#list.length;
  }

  /** The lifecycle (tests and stats). */
  get lifecycle(): DecalLifecycle {
    return this.#lifecycle;
  }

  /** The mesh of a decal, once built (tests). */
  meshOf(id: EntityId): Mesh | null {
    return this.#slots.get(id)?.mesh ?? null;
  }

  /** Subscribes to the decal query (existing Entities get a slot at once). Outside phases. */
  start(): void {
    const query = this.#options.world.query({ with: ["transform", "decal"] });
    for (const entity of query) this.#add(entity);
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /**
   * One Frame (preRender): lifecycle, builds and placement. `origin` is the Floating Origin;
   * `deltaS` defaults to the Frame's simulated delta (`time.delta`).
   */
  update(
    origin: Readonly<Vec3>,
    level: QualityLevel,
    deltaS: number = this.#options.world.resource("time").delta,
  ): void {
    this.#lifecycle.update(deltaS, DECAL_LIMITS[level], this.#despawn);
    for (let index = 0; index < this.#list.length; index++) {
      this.#refresh(this.#list[index], origin);
    }
  }

  /** Removes every decal mesh and frees its resources. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    for (const id of [...this.#slots.keys()]) this.#remove(id);
    this.#lifecycle.clear();
  }

  #add(entity: DecalEntity): void {
    if (this.#slots.has(entity.id)) return;
    const slot: DecalSlot = {
      entity,
      life: this.#lifecycle.add(entity),
      state: "loading",
      handle: null,
      mesh: null,
      material: null,
      toyMaterial: null,
      texture: "",
      color: entity.decal.color,
      sizeX: entity.decal.size.x,
      sizeY: entity.decal.size.y,
      sizeZ: entity.decal.size.z,
      materialClass: this.#options.materialClass(),
      builds: 0,
      wait: 0,
    };
    this.#acquire(slot);
    this.#slots.set(entity.id, slot);
    this.#list.push(slot);
  }

  #remove(id: EntityId): void {
    const slot = this.#slots.get(id);
    if (slot === undefined) return;
    this.#slots.delete(id);
    const index = this.#list.indexOf(slot);
    if (index >= 0) this.#list.splice(index, 1);
    this.#lifecycle.remove(id);
    this.#dropMesh(slot);
    if (slot.handle !== null && slot.handle.status !== "released") slot.handle.release();
    slot.handle = null;
  }

  /** Follows the texture, builds when ready and places the mesh. */
  #refresh(slot: DecalSlot, origin: Readonly<Vec3>): void {
    const decal = slot.entity.decal;
    if (
      decal.texture !== slot.texture || decal.color !== slot.color ||
      decal.size.x !== slot.sizeX || decal.size.y !== slot.sizeY || decal.size.z !== slot.sizeZ
    ) {
      this.#dropMesh(slot);
      slot.color = decal.color;
      slot.sizeX = decal.size.x;
      slot.sizeY = decal.size.y;
      slot.sizeZ = decal.size.z;
      slot.builds = 0;
      if (decal.texture !== slot.texture) this.#acquire(slot);
      else if (slot.state !== "failed" && slot.state !== "none") slot.state = "loading";
    } else if (slot.mesh !== null && this.#options.materialClass() !== slot.materialClass) {
      // A Quality switch: the toon lighting model is fixed per material, so build again.
      this.#dropMesh(slot);
      slot.builds = 0;
      slot.state = "build";
    }
    if (slot.state === "loading") this.#followHandle(slot);
    if (slot.state === "empty" && --slot.wait <= 0) slot.state = "build";
    if (slot.state === "build") this.#build(slot, origin);
    const mesh = slot.mesh;
    if (mesh === null || slot.material === null) return;
    const transform = slot.entity.transform;
    const p = transform.position;
    const r = transform.rotation;
    mesh.position.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
    mesh.quaternion.set(r.x, r.y, r.z, r.w);
    mesh.renderOrder = DECAL_RENDER_ORDER + decal.order;
    mesh.visible = slot.life.fade > 0;
    slot.material.opacity.value = decal.opacity * slot.life.fade;
  }

  /** (Re)acquires the decal's texture handle. */
  #acquire(slot: DecalSlot): void {
    if (slot.handle !== null && slot.handle.status !== "released") slot.handle.release();
    slot.handle = null;
    slot.texture = slot.entity.decal.texture;
    if (slot.texture === "") {
      slot.state = "none";
      return;
    }
    slot.state = "loading";
    const assets = this.#registry();
    if (assets === null) {
      this.#fail(slot, "the Game has no Asset registry");
      return;
    }
    slot.handle = assets.acquire(slot.texture);
  }

  #followHandle(slot: DecalSlot): void {
    const handle = slot.handle;
    if (handle === null) return;
    if (handle.status === "ready") {
      if (handle.type !== "texture") this.#fail(slot, `it is a ${handle.type} Asset`);
      else slot.state = "build";
    } else if (handle.status === "failed") {
      this.#fail(slot, handle.error?.message ?? "the load failed");
    }
  }

  #fail(slot: DecalSlot, reason: string): void {
    slot.state = "failed";
    if (this.#warned.has(slot.texture)) return;
    this.#warned.add(slot.texture);
    log.warn(decalErrors.decalTextureUnavailable({ texture: slot.texture, reason }));
  }

  /** Builds the mesh against the surfaces inside the box (allocates; once per decal). */
  #build(slot: DecalSlot, origin: Readonly<Vec3>): void {
    const { three, world, scene, materials } = this.#options;
    const decal = slot.entity.decal;
    const p = slot.entity.transform.position;
    const projector = {
      center: { x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z },
      rotation: slot.entity.transform.rotation,
      size: decal.size,
    };
    const sources = collectDecalSources(
      scene as unknown as { readonly children: readonly DecalTargetObject[] },
      world,
      projector,
    );
    const data = this.#options.buildGeometry(projector, sources);
    slot.builds++;
    if (data.vertexCount === 0) {
      slot.state = slot.builds >= DECAL_MAX_BUILDS ? "built" : "empty";
      slot.wait = DECAL_RETRY_FRAMES;
      return;
    }
    const entry = materials.acquireEntry({
      family: "paper",
      colorRef: decal.color,
      roleClass: "environment",
      parallaxLayer: -1,
      rimScale: 1,
      kind: "solid",
    });
    slot.materialClass = this.#options.materialClass();
    const handle = this.#options.createMaterial(
      slot.handle!.value as Texture,
      entry.handle.uniforms,
      slot.materialClass,
    );
    const mesh = new three.Mesh(geometryOf(three, data), handle.material);
    mesh.name = `toyart:decal:${slot.entity.id}`;
    tagRenderPass(mesh, "decal"); // M24 §4.2
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    slot.mesh = mesh;
    slot.material = handle;
    slot.toyMaterial = entry.handle.material;
    slot.state = "built";
  }

  /** Removes the built mesh and gives back its material (the texture handle stays). */
  #dropMesh(slot: DecalSlot): void {
    if (slot.mesh !== null) {
      slot.mesh.removeFromParent();
      slot.mesh.geometry.dispose();
    }
    slot.material?.dispose();
    if (slot.toyMaterial !== null) this.#options.materials.release(slot.toyMaterial);
    slot.mesh = null;
    slot.material = null;
    slot.toyMaterial = null;
  }

  /** The Game's Asset registry, looked up once (null without the assets Plugin). */
  #registry(): Pick<AssetRegistry, "acquire"> | null {
    if (this.#assets === undefined && this.#options.assets !== undefined) {
      this.#assets = this.#options.assets;
    }
    if (this.#assets === undefined) {
      const world = this.#options.world;
      const has = world.registry.resources().some((resource) => resource.name === "assets");
      this.#assets = has ? world.resource("assets") : null;
    }
    return this.#assets;
  }
}

/** A three geometry of the built data (position, normal, uv; bounds for culling). */
function geometryOf(three: ThreeModule, data: DecalGeometryData) {
  const geometry = new three.BufferGeometry();
  geometry.setAttribute("position", new three.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new three.Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute("uv", new three.Float32BufferAttribute(data.uvs, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
