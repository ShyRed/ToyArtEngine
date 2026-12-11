/**
 * Instanced batches of generated content (M11 contract §11.3, §11.4, REN-18): one `InstancedMesh`
 * per (mesh key, part) per owner Entity, drawn with the family's `generatedInstanced` toy
 * material (vertex colors, sway, instance tint, distance fade).
 *
 * - `instanceMatrix` from the 5-float transforms; `instanceTint`, `instanceOrigin` and
 *   `ownerState` (M23 §4.4: zero fade and hidden, and the sway phase: the rank, or
 *   `NO_FADE_PHASE` for Kit Grids) per instance (`instance_data.ts`).
 * - Density: instances are sorted by rank, so `count = densityCount(ranks, decorDensity)`; a
 *   Quality switch changes `count` only (no new buffers, no regeneration).
 * - Each Frame the owner's transform (minus the Floating Origin) places its meshes; an owner with
 *   `hidden`, or hidden by the editor, is not drawn.
 * - Thinned decor casts no shadow, like the felt tufts; the rest does.
 * - Since M23 (§6.1): decor placements of more than `DECOR_CELL_INSTANCES` instances are built as
 *   one draw per Decor Cell (`decor_cells.ts`), and {@link InstancedBatches.cullDecor} hides decor
 *   draws beyond the decor cull distance on the CPU each Frame. Every draw records its largest
 *   instance scale in `userData.toyartMaxInstanceScale` (M23 §5.2, far cascade filter).
 * - The bounding sphere covers every instance (computed at the full count), so raising the decor
 *   density never culls instances that came back.
 * - New content is built one draw per apply slice and staged at instance count 0
 *   ({@link InstancedBatches.prepare}, `prepared_draws.ts`), then swapped in together
 *   ({@link InstancedBatches.showPrepared}): building every batch of a village in one step, and
 *   their first draws in the Frame of the swap, were main-thread tasks of 40 ms and more on a slow
 *   CPU (M11 invariant 6). Staged draws are placed like shown ones and draw nothing.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { Scene, ThreeModule } from "../three_types.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { type InstancedMesh, type ThreeWithExtras, withExtras } from "../particles/three_extras.ts";
import type { Material } from "../three_types.ts";
import { disposeDrawGeometry, drawGeometry } from "./generated_geometry.ts";
import type { GeneratedMeshCache, MeshEntry } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "./generated_types.ts";
import { decorCellCulled, type DecorSphere } from "./decor_cells.ts";
import { densityCount, instanceArrays, MAX_INSTANCE_SCALE_KEY } from "./instance_data.ts";
import { type DrawSource, PreparedDraws } from "./prepared_draws.ts";
import { swapRemove } from "./swap_remove.ts";
import {
  INSTANCE_ORIGIN_ATTRIBUTE,
  INSTANCE_TINT_ATTRIBUTE,
  NO_FADE_PHASE,
} from "./generated_vertex.ts";
import {
  OWNER_STATE_ATTRIBUTE,
  OWNER_STATE_FLOATS,
  ownerStateArray,
} from "./generated_attributes.ts";

/** A placement whose mesh is colored and ready to draw. */
export interface ReadyPlacement {
  readonly placement: GeneratedPlacement;
  readonly entry: MeshEntry;
}

/** One built instanced draw. */
export interface InstancedDraw {
  readonly entry: MeshEntry;
  readonly mesh: InstancedMesh;
  readonly material: Material;
  readonly ranks: Float32Array;
  readonly thins: boolean;
  /** Since M23 (§6.1): the bounding sphere of a decor draw in its owner's space, else null. */
  readonly decorSphere: DecorSphere | null;
  /** True while {@link InstancedBatches.cullDecor} hides the draw (reset by each sync). */
  decorCulled: boolean;
}

interface OwnerDraws {
  readonly owner: GeneratedOwner;
  readonly draws: InstancedDraw[];
  /** The cache acquisitions the draws hold (one per placement). */
  readonly entries: readonly MeshEntry[];
}

/** The instanced batches of one backend (see the module doc). */
export class InstancedBatches {
  readonly #three: ThreeWithExtras;
  readonly #world: World;
  readonly #scene: Scene;
  readonly #materials: GeneratedMaterialSource;
  readonly #cache: GeneratedMeshCache;
  readonly #owners = new Map<EntityId, OwnerDraws>();
  /** The values of `#owners`, walked every Frame. */
  readonly #ownerList: OwnerDraws[] = [];
  /** New content being built (staged draws, placed every Frame). */
  readonly #staged: PreparedDraws[] = [];
  #editorHidden: ReadonlySet<EntityId> = new Set();
  #density: number;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Scene,
    materials: GeneratedMaterialSource,
    cache: GeneratedMeshCache,
    decorDensity: number,
  ) {
    this.#cache = cache;
    this.#three = withExtras(three);
    this.#world = world;
    this.#scene = scene;
    this.#materials = materials;
    this.#density = decorDensity;
  }

  /** The decor density in effect. */
  get decorDensity(): number {
    return this.#density;
  }

  /**
   * Replaces an owner's instanced draws with one per (placement, part), built at once (tests;
   * the apply queue uses {@link InstancedBatches.prepare}). Takes over the cache acquisition of
   * every ready entry (released with the draws).
   */
  show(owner: GeneratedOwner, ready: readonly ReadyPlacement[]): void {
    const prepared = this.prepare(owner, ready);
    while (!prepared.step()) continue;
    this.showPrepared(prepared);
  }

  /**
   * The draws of an owner's new content, built and staged one per {@link PreparedDraws.step}
   * (every ready entry must be colored and have its bounding spheres).
   */
  prepare(owner: GeneratedOwner, ready: readonly ReadyPlacement[]): PreparedDraws {
    const prepared = new PreparedDraws(owner, ready, {
      build: (source) => this.#createDraw(owner, source),
      release: (draw) => {
        // Staged draws may have uploaded the shared attributes: the last user frees them.
        draw.mesh.removeFromParent();
        disposeDrawGeometry(draw.mesh.geometry, draw.entry.users <= 1);
        this.#materials.release(draw.material);
      },
      close: (closed) => swapRemove(this.#staged, closed),
    });
    this.#staged.push(prepared);
    return prepared;
  }

  /**
   * Replaces the owner's instanced draws with prepared ones (every draw built): sets their
   * instance counts. Takes over the cache acquisition of every ready entry (released with the
   * draws).
   */
  showPrepared(prepared: PreparedDraws): void {
    const { owner, ready } = prepared;
    const draws = [...prepared.take()];
    this.remove(owner.id);
    for (const draw of draws) {
      draw.mesh.count = densityCount(draw.ranks, this.#density, draw.thins);
    }
    const entries = ready.map((item) => item.entry);
    if (entries.length === 0) return;
    const drawn: OwnerDraws = { owner, draws, entries };
    this.#owners.set(owner.id, drawn);
    this.#ownerList.push(drawn);
  }

  /** Removes an owner's draws. */
  remove(owner: EntityId): void {
    const drawn = this.#owners.get(owner);
    if (drawn === undefined) return;
    this.#owners.delete(owner);
    swapRemove(this.#ownerList, drawn);
    for (const draw of drawn.draws) {
      draw.mesh.removeFromParent();
      disposeDrawGeometry(draw.mesh.geometry, draw.entry.users <= 1);
      this.#materials.release(draw.material);
    }
    for (const entry of drawn.entries) this.#cache.release(entry);
  }

  /** The draws of an owner (tests, debugging). */
  meshesOf(owner: EntityId): readonly InstancedMesh[] {
    return this.#owners.get(owner)?.draws.map((draw) => draw.mesh) ?? [];
  }

  /** The cache entries an owner's draws hold, one per placement (tests, debugging). */
  entriesOf(owner: EntityId): readonly MeshEntry[] {
    return this.#owners.get(owner)?.entries ?? [];
  }

  /** True when the owner has instanced draws. */
  has(owner: EntityId): boolean {
    return this.#owners.has(owner);
  }

  /** The Entities the editor hides (a live set, read every Frame). */
  setEditorHidden(hidden: ReadonlySet<EntityId>): void {
    this.#editorHidden = hidden;
  }

  /** Every owner's draws as picking candidates (owner id, the draw). */
  *pickCandidates(): IterableIterator<{ readonly id: EntityId; readonly object: InstancedMesh }> {
    for (const [id, { draws }] of this.#owners) {
      for (const draw of draws) yield { id, object: draw.mesh };
    }
  }

  /** Quality switch: sets every thinned batch's `count` for a new decor density. */
  setDecorDensity(density: number): void {
    if (density === this.#density) return;
    this.#density = density;
    for (const { draws } of this.#ownerList) {
      for (const draw of draws) draw.mesh.count = densityCount(draw.ranks, density, draw.thins);
    }
  }

  /**
   * Each Frame: places every owner's meshes (staged ones too) by its transform, minus the
   * Floating Origin.
   */
  sync(origin: Readonly<Vec3>): void {
    const owners = this.#ownerList;
    for (let o = 0; o < owners.length; o++) this.#place(owners[o].owner, owners[o].draws, origin);
    const staged = this.#staged;
    for (let p = 0; p < staged.length; p++) this.#place(staged[p].owner, staged[p].built, origin);
  }

  #place(owner: GeneratedOwner, draws: readonly InstancedDraw[], origin: Readonly<Vec3>): void {
    const { position, rotation, scale } = owner.transform;
    const hidden = this.#world.has(owner, "hidden") || this.#editorHidden.has(owner.id);
    for (let index = 0; index < draws.length; index++) {
      const mesh = draws[index].mesh;
      mesh.position.set(position.x - origin.x, position.y - origin.y, position.z - origin.z);
      mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      mesh.scale.set(scale.x, scale.y, scale.z);
      mesh.visible = !hidden;
      draws[index].decorCulled = false;
    }
  }

  /**
   * Each Frame after {@link InstancedBatches.sync} (M23 §6.1): hides every decor draw whose
   * bounding sphere's nearest point is farther than `cullDistance` from `camera` (World
   * Positions), and shows again a draw an earlier cull since the sync hid that is in range now
   * (the editor's capture culls twice, from the rig and then from the View Override, with no sync
   * between). A draw `hidden` or editor-hidden stays hidden. Returns the decor draws culled.
   * Allocation-free.
   */
  cullDecor(camera: Readonly<Vec3>, cullDistance: number): number {
    let culled = 0;
    const owners = this.#ownerList;
    for (let o = 0; o < owners.length; o++) {
      const transform = owners[o].owner.transform;
      const draws = owners[o].draws;
      for (let index = 0; index < draws.length; index++) {
        const draw = draws[index];
        const sphere = draw.decorSphere;
        if (sphere === null || (!draw.mesh.visible && !draw.decorCulled)) continue;
        if (decorCellCulled(sphere, transform, camera, cullDistance)) {
          draw.mesh.visible = false;
          draw.decorCulled = true;
          culled++;
        } else if (draw.decorCulled) {
          draw.mesh.visible = true;
          draw.decorCulled = false;
        }
      }
    }
    return culled;
  }

  /** Writes the batches, instances held and instances drawn after density. Allocation-free. */
  writeCounts(out: { batches: number; instances: number; visibleInstances: number }): void {
    let batches = 0, instances = 0, visibleInstances = 0;
    const owners = this.#ownerList;
    for (let o = 0; o < owners.length; o++) {
      const draws = owners[o].draws;
      for (let index = 0; index < draws.length; index++) {
        const draw = draws[index];
        batches++;
        instances += draw.ranks.length;
        visibleInstances += draw.mesh.count;
      }
    }
    out.batches = batches;
    out.instances = instances;
    out.visibleInstances = visibleInstances;
  }

  /** Removes every draw, staged ones included. */
  dispose(): void {
    for (const prepared of [...this.#staged]) prepared.dispose();
    for (const owner of [...this.#owners.keys()]) this.remove(owner);
  }

  /** Creates a draw and stages it: in the scene at instance count 0 (it draws nothing yet). */
  #createDraw(owner: GeneratedOwner, { placement, part, entry }: DrawSource): InstancedDraw {
    const three = this.#three;
    const data = instanceArrays(
      placement.transforms,
      placement.tints,
      placement.ranks,
      placement.footprintScale ?? 1,
    );
    if (!placement.fades) data.phases.fill(NO_FADE_PHASE);
    const geometry = drawGeometry(three as unknown as ThreeModule, part, true);
    geometry.setAttribute(
      INSTANCE_TINT_ATTRIBUTE,
      new three.InstancedBufferAttribute(data.tints, 2),
    );
    geometry.setAttribute(
      INSTANCE_ORIGIN_ATTRIBUTE,
      new three.InstancedBufferAttribute(data.origins, 3),
    );
    // M23 §4.4: every generatedInstanced geometry carries ownerState (shown, no fade; the phase).
    geometry.setAttribute(
      OWNER_STATE_ATTRIBUTE,
      new three.InstancedBufferAttribute(ownerStateArray(data.phases), OWNER_STATE_FLOATS),
    );
    const material = this.#materials.acquire(part.family, true, part.part.bake);
    const mesh = new three.InstancedMesh(geometry, material, Math.max(1, data.count));
    mesh.instanceMatrix.array.set(data.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    // The sphere over every instance first: three.js computes it over `count` instances only.
    mesh.count = data.count;
    mesh.computeBoundingSphere();
    mesh.count = 0;
    mesh.name = `generated:${owner.id}:${entry.key}:${part.family}`;
    mesh.userData.entityId = owner.id;
    mesh.userData[MAX_INSTANCE_SCALE_KEY] = data.maxScale; // M23 §5.2
    mesh.castShadow = !placement.thins;
    mesh.receiveShadow = true;
    this.#scene.add(mesh as never);
    const bounds = mesh.boundingSphere;
    const decorSphere = placement.fades && bounds !== null
      ? { x: bounds.center.x, y: bounds.center.y, z: bounds.center.z, radius: bounds.radius }
      : null;
    return {
      entry,
      mesh,
      material,
      ranks: placement.ranks,
      thins: placement.thins,
      decorSphere,
      decorCulled: false,
    };
  }
}
