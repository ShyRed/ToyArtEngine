/**
 * Felt tufts (M03 contract §9.4): one `InstancedMesh` per `transform + feltTufts` Entity, one draw per
 * patch on every Quality Preset.
 *
 * - Instances come from the `scatterPoints` Generator (`deriveSeed(seed, "tufts")`, width, depth,
 *   `density · quality.scatterDensity`), each with a seeded yaw, a 0.8–1.2 scale and a sway phase.
 * - The instance buffer is sized for the densest Quality Preset (`high`, scatterDensity 1) when the
 *   patch appears, so a Quality switch (`setScatterDensity`, switch only) rewrites the instances
 *   and `count` and never replaces a buffer or rebuilds anything.
 * - Material: the toy `fuzz` graph with the tuft sway stage (`tuft_vertex.ts`) when a
 *   `tuftMaterial` source is given; otherwise the felt `solid` material of the patch color (no sway).
 * - Headless Games have the Entity and no tufts; nothing gameplay-related reads tufts.
 *
 * @module
 */

import {
  deriveSeed,
  type EntityId,
  type EntityWith,
  SeededRandom,
  type Unsubscribe,
  type Vec2,
  type World,
} from "@toyart/core";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { ToyMaterialsApi } from "../seams.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import type { Material, Scene, ThreeModule } from "../three_types.ts";
import {
  type ExtraBufferGeometry,
  type InstancedBufferAttribute,
  type InstancedMesh,
  type Matrix4,
  type ThreeWithExtras,
  withExtras,
} from "../particles/three_extras.ts";
import { TOY_BIND_POSITION_ATTRIBUTE } from "../materials/toy_attributes.ts";
import { buildTuftCluster } from "./tuft_geometry.ts";
import { TUFT_PHASE_ATTRIBUTE } from "./tuft_vertex.ts";
import { generatorsOf } from "./world_generators.ts";

/** An Entity with a felt tuft patch. */
export type TuftEntity = EntityWith<"transform" | "feltTufts">;

/** Where tuft materials come from (the toy tuft graph); optional. */
export interface TuftMaterialSource {
  acquire(colorRef: string): Material;
  release(material: Material): void;
}

/** Options of {@link TuftMeshes}. */
export interface TuftMeshesOptions {
  /** The swaying tuft graph. Default: the felt `solid` toy material (static tufts). */
  readonly tuftMaterial?: TuftMaterialSource;
  /** Generators for the scatter. Default: the World's `generators` Resource, else the shipped ones. */
  readonly generators?: GeneratorRegistry;
}

/** The densest scatterDensity a patch's instance buffer is sized for (`high`). */
const MAX_SCATTER_DENSITY = 1;
/** Instance scale range. */
const MIN_SCALE = 0.8;
const MAX_SCALE = 1.2;

interface TuftPatch {
  readonly entity: TuftEntity;
  mesh: InstancedMesh;
  material: Material;
  phases: InstancedBufferAttribute;
  /** Instance slots the buffers hold (the high-density count). */
  capacity: number;
  /** Component values the patch was built from (change detection). */
  width: number;
  depth: number;
  density: number;
  seed: number;
  color: string;
}

/** The felt tuft patches of one backend (see the module doc). */
export class TuftMeshes {
  readonly #three: ThreeWithExtras;
  readonly #world: World;
  readonly #scene: Scene;
  readonly #materials: ToyMaterialsApi;
  readonly #options: TuftMeshesOptions;
  readonly #cluster: ExtraBufferGeometry;
  readonly #patches: TuftPatch[] = [];
  readonly #byId = new Map<EntityId, TuftPatch>();
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #matrix: Matrix4;
  readonly #generators: GeneratorRegistry;
  #scatterDensity: number;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Scene,
    materials: ToyMaterialsApi,
    scatterDensity: number,
    options: TuftMeshesOptions = {},
  ) {
    this.#three = withExtras(three);
    this.#world = world;
    this.#scene = scene;
    this.#materials = materials;
    this.#options = options;
    this.#scatterDensity = scatterDensity;
    this.#matrix = new this.#three.Matrix4();
    this.#generators = options.generators ?? generatorsOf(world);
    const cluster = buildTuftCluster();
    this.#cluster = new this.#three.BufferGeometry();
    this.#cluster.setAttribute("position", new three.Float32BufferAttribute(cluster.positions, 3));
    this.#cluster.setAttribute("normal", new three.Float32BufferAttribute(cluster.normals, 3));
    // The felt `solid` fallback reads its detail position from toyBindPosition (M04 §12.4): the
    // cluster's own local position, as for the unit geometries of `mesh` Entities.
    this.#cluster.setAttribute(
      TOY_BIND_POSITION_ATTRIBUTE,
      new three.Float32BufferAttribute(cluster.positions, 3),
    );
    const query = world.query({ with: ["transform", "feltTufts"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** The density multiplier in effect. */
  get scatterDensity(): number {
    return this.#scatterDensity;
  }

  /** Patches drawn. */
  get size(): number {
    return this.#patches.length;
  }

  /** The instanced mesh of a patch Entity, if drawn. */
  meshOf(id: EntityId): InstancedMesh | undefined {
    return this.#byId.get(id)?.mesh;
  }

  /** Quality switch only: rewrite every patch's instances and count for this density multiplier. */
  setScatterDensity(scatterDensity: number): void {
    if (scatterDensity === this.#scatterDensity) return;
    this.#scatterDensity = scatterDensity;
    for (const patch of this.#patches) this.#writeInstances(patch);
  }

  /** Each Frame: place the patches; rebuild a patch whose feltTufts data changed. */
  sync(frame: SyncFrame): void {
    for (let index = 0; index < this.#patches.length; index++) {
      const patch = this.#patches[index];
      const tufts = patch.entity.feltTufts;
      if (
        tufts.width !== patch.width || tufts.depth !== patch.depth ||
        tufts.density !== patch.density || tufts.seed !== patch.seed || tufts.color !== patch.color
      ) {
        this.#rebuild(patch);
      }
      const { position, rotation, scale } = patch.entity.transform;
      const mesh = patch.mesh;
      mesh.position.set(
        position.x - frame.origin.x,
        position.y - frame.origin.y,
        position.z - frame.origin.z,
      );
      mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      mesh.scale.set(scale.x, scale.y, scale.z);
      mesh.visible = !this.#world.has(patch.entity, "hidden");
    }
  }

  /** Removes every patch and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const patch of this.#patches) this.#disposePatch(patch);
    this.#patches.length = 0;
    this.#byId.clear();
    this.#cluster.dispose();
  }

  #add(entity: TuftEntity): void {
    if (this.#byId.has(entity.id)) return;
    const patch = this.#create(entity);
    this.#patches.push(patch);
    this.#byId.set(entity.id, patch);
  }

  #remove(id: EntityId): void {
    const patch = this.#byId.get(id);
    if (patch === undefined) return;
    this.#disposePatch(patch);
    this.#byId.delete(id);
    const index = this.#patches.indexOf(patch);
    const last = this.#patches.pop();
    if (last !== undefined && last !== patch) this.#patches[index] = last;
  }

  #rebuild(patch: TuftPatch): void {
    this.#disposePatch(patch);
    Object.assign(patch, this.#create(patch.entity));
  }

  #create(entity: TuftEntity): TuftPatch {
    const tufts = entity.feltTufts;
    const three = this.#three;
    const capacity = Math.max(
      1,
      this.#points(tufts, Math.max(MAX_SCATTER_DENSITY, this.#scatterDensity)).length,
    );
    const geometry = this.#cluster.clone();
    const phases = new three.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute(TUFT_PHASE_ATTRIBUTE, phases);
    const material = this.#acquireMaterial(tufts.color);
    const mesh = new three.InstancedMesh(geometry, material, capacity);
    mesh.name = `tufts:${entity.id}`;
    mesh.userData.entityId = entity.id;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.#scene.add(mesh as never);
    const patch: TuftPatch = {
      entity,
      mesh,
      material,
      phases,
      capacity,
      width: tufts.width,
      depth: tufts.depth,
      density: tufts.density,
      seed: tufts.seed,
      color: tufts.color,
    };
    this.#writeInstances(patch);
    return patch;
  }

  /** Scatter points at this density multiplier -> instance matrices, phases and count. */
  #writeInstances(patch: TuftPatch): void {
    const tufts = patch.entity.feltTufts;
    const points = this.#points(tufts, this.#scatterDensity);
    const count = Math.min(points.length, patch.capacity);
    const random = new SeededRandom(deriveSeed(tufts.seed, "tuftInstances"));
    const position = { x: 0, y: 0, z: 0 };
    const rotation = { x: 0, y: 0, z: 0, w: 1 };
    const scale = { x: 1, y: 1, z: 1 };
    for (let index = 0; index < count; index++) {
      const yaw = random.float() * 2 * Math.PI;
      const size = random.range(MIN_SCALE, MAX_SCALE);
      position.x = points[index].x;
      position.z = points[index].y;
      rotation.y = Math.sin(yaw / 2);
      rotation.w = Math.cos(yaw / 2);
      scale.x = size;
      scale.y = size;
      scale.z = size;
      patch.mesh.setMatrixAt(index, this.#matrix.compose(position, rotation, scale));
      patch.phases.array[index] = random.float() * 2 * Math.PI;
    }
    patch.mesh.count = count;
    patch.mesh.instanceMatrix.needsUpdate = true;
    patch.phases.needsUpdate = true;
    patch.mesh.computeBoundingSphere();
  }

  #points(tufts: TuftEntity["feltTufts"], scatterDensity: number): Vec2[] {
    return this.#generators.run<Vec2[]>("scatterPoints", deriveSeed(tufts.seed, "tufts"), {
      width: tufts.width,
      depth: tufts.depth,
      density: Math.min(100, tufts.density * scatterDensity),
    });
  }

  #acquireMaterial(color: string): Material {
    const source = this.#options.tuftMaterial;
    if (source !== undefined) return source.acquire(color);
    return this.#materials.acquire({
      family: "felt",
      colorRef: color,
      roleClass: "environment",
      parallaxLayer: -1,
      rimScale: 1,
      kind: "solid",
    });
  }

  #disposePatch(patch: TuftPatch): void {
    patch.mesh.removeFromParent();
    patch.mesh.geometry.dispose();
    const source = this.#options.tuftMaterial;
    if (source !== undefined) source.release(patch.material);
    else this.#materials.release(patch.material);
  }
}
