/**
 * The particle render objects (REN-15, M03 contract §9.3): one `InstancedMesh` per particle shape
 * and material kind, each drawing its own ring buffer up to the high-water mark.
 *
 * - Material kinds: `toon` presets use the `particleSolid` graph (family clay), `paper` presets
 *   `particlePaper` (family paper), `emissive` presets `particleEmissive` (family emissive, writes the
 *   `emissive` MRT channel so sparkles bloom). The base color is white; each particle's color comes
 *   from the instanced `particleColor` attribute, which is also the mesh's `instanceColor`.
 * - All particle attributes view one interleaved instanced buffer (the ring's records), so a mesh
 *   uses at most five vertex buffers (position, normal, uv, records, instance matrices) of WebGPU's 8.
 * - The meshes every shipped preset needs exist from the start (so their render objects build with
 *   the Level, not at the first burst); a mesh for an unused combination is created on first use.
 * - The mesh sits at the negated Floating Origin with identity instance matrices; the vertex stage
 *   puts World Positions in object space. `frustumCulled` is off (particles move in the shader).
 * - `count` = the ring's high-water mark; changing it rebuilds nothing. Capacity changes (Quality
 *   switches only) recreate the meshes.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import {
  PARTICLE_PRESETS,
  type ParticlePreset,
  type ParticlePresetName,
} from "../../particles/particle_presets.ts";
import type { MaterialKeyParts } from "../../materials/material_key.ts";
import type { ToyMaterialsApi } from "../seams.ts";
import type { BufferAttribute, BufferGeometry, Scene, ThreeModule } from "../three_types.ts";
import { createParticleGeometry, type ParticleShape } from "./particle_geometries.ts";
import {
  PARTICLE_ATTRIBUTES,
  PARTICLE_RECORD_STRIDE,
  type ParticleAttributeKey,
  ParticleRing,
} from "./particle_ring.ts";
import {
  type ExtraBufferGeometry,
  type InstancedBufferAttribute,
  type InstancedInterleavedBuffer,
  type InstancedMesh,
  type InterleavedBufferAttribute,
  type ThreeWithExtras,
  withExtras,
} from "./three_extras.ts";

/** A particle preset's material kind. */
export type ParticleMaterial = ParticlePreset["material"];

/** Material key parts per particle material kind (white base; color per instance). */
const MATERIAL_PARTS: Readonly<Record<ParticleMaterial, MaterialKeyParts>> = {
  toon: material("clay", "particleSolid"),
  paper: material("paper", "particlePaper"),
  emissive: material("emissive", "particleEmissive"),
};

const ATTRIBUTE_KEYS = Object.keys(PARTICLE_ATTRIBUTES) as ParticleAttributeKey[];

/** One upload range, in array elements. */
interface UpdateRange {
  start: number;
  count: number;
}

/** One instanced particle mesh and its ring buffer. */
export class ParticleMesh {
  readonly shape: ParticleShape;
  readonly material: ParticleMaterial;
  readonly ring: ParticleRing;
  readonly mesh: InstancedMesh;
  /** The ring's records as one instanced vertex buffer; every particle attribute views it. */
  readonly records: InstancedInterleavedBuffer;
  /** Two reusable update ranges (head and wrapped tail), so uploads never allocate. */
  readonly #head: UpdateRange = { start: 0, count: 0 };
  readonly #tail: UpdateRange = { start: 0, count: 0 };

  constructor(
    three: ThreeWithExtras,
    shapeGeometry: BufferGeometry,
    material: ToyMaterialsApi,
    shape: ParticleShape,
    kind: ParticleMaterial,
    capacity: number,
  ) {
    this.shape = shape;
    this.material = kind;
    this.ring = new ParticleRing(capacity);
    const geometry = (shapeGeometry as ExtraBufferGeometry).clone();
    this.records = new three.InstancedInterleavedBuffer(this.ring.data, PARTICLE_RECORD_STRIDE)
      .setUsage(three.DynamicDrawUsage);
    let color: InterleavedBufferAttribute | null = null;
    for (const key of ATTRIBUTE_KEYS) {
      const { name, itemSize, offset } = PARTICLE_ATTRIBUTES[key];
      const attribute = new three.InterleavedBufferAttribute(this.records, itemSize, offset);
      geometry.setAttribute(name, attribute as unknown as BufferAttribute);
      if (key === "color") color = attribute;
    }
    this.mesh = new three.InstancedMesh(
      geometry,
      material.acquire(MATERIAL_PARTS[kind]),
      this.ring.capacity,
    );
    this.mesh.name = `particles:${shape}:${kind}`;
    // three binds an interleaved instance color through the same records buffer (no extra slot).
    this.mesh.instanceColor = color as unknown as InstancedBufferAttribute;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  /** Uploads the slots written since the last upload and draws up to the high-water mark. */
  upload(): void {
    const ring = this.ring;
    this.mesh.count = ring.count;
    if (ring.dirtyCount === 0) return;
    const first = ring.dirtyFirst;
    const head = Math.min(ring.dirtyCount, ring.capacity - first);
    const wrapped = ring.dirtyCount - head;
    // Equivalent to clearUpdateRanges() + addUpdateRange(), with reused range objects (and no
    // length = 0, which would drop the array's storage).
    const ranges = this.records.updateRanges;
    this.#head.start = first * PARTICLE_RECORD_STRIDE;
    this.#head.count = head * PARTICLE_RECORD_STRIDE;
    this.#tail.start = 0;
    this.#tail.count = wrapped * PARTICLE_RECORD_STRIDE;
    ranges[0] = this.#head;
    if (wrapped > 0) ranges[1] = this.#tail;
    ranges.length = wrapped > 0 ? 2 : 1;
    this.records.needsUpdate = true;
    ring.clearDirty();
  }
}

/** Every particle mesh of one backend (see the module doc). */
export class ParticleMeshes {
  readonly #three: ThreeWithExtras;
  readonly #scene: Scene;
  readonly #materials: ToyMaterialsApi;
  readonly #geometries = new Map<ParticleShape, BufferGeometry>();
  /** Indexed by `shape:material`. */
  readonly #meshes = new Map<string, ParticleMesh>();
  /** The same meshes as a dense list (allocation-free iteration). */
  readonly #list: ParticleMesh[] = [];
  /** The mesh per preset name, so a spawn finds its ring without building a key string. */
  readonly #byPreset = new Map<ParticlePresetName, ParticleMesh>();
  #capacity: number;

  constructor(three: ThreeModule, scene: Scene, materials: ToyMaterialsApi, capacity: number) {
    this.#three = withExtras(three);
    this.#scene = scene;
    this.#materials = materials;
    this.#capacity = capacity;
    for (const preset of Object.values(PARTICLE_PRESETS)) {
      this.meshFor(preset.shape, preset.material);
    }
  }

  /** Ring capacity of every mesh. */
  get capacity(): number {
    return this.#capacity;
  }

  /** The meshes in creation order. */
  get meshes(): readonly ParticleMesh[] {
    return this.#list;
  }

  /** The mesh of a shape and material kind (created on first use). */
  meshFor(shape: ParticleShape, material: ParticleMaterial): ParticleMesh {
    const key = `${shape}:${material}`;
    let mesh = this.#meshes.get(key);
    if (mesh === undefined) {
      mesh = this.#create(shape, material);
      this.#meshes.set(key, mesh);
      this.#list.push(mesh);
    }
    return mesh;
  }

  /** The mesh a preset's particles go to (allocation-free after the first call per preset). */
  meshForPreset(name: ParticlePresetName): ParticleMesh {
    let mesh = this.#byPreset.get(name);
    if (mesh === undefined) {
      const preset = PARTICLE_PRESETS[name];
      mesh = this.meshFor(preset.shape, preset.material);
      this.#byPreset.set(name, mesh);
    }
    return mesh;
  }

  /** Quality switch only: recreates every mesh with rings of `capacity` (live particles dropped). */
  setCapacity(capacity: number): void {
    if (capacity === this.#capacity) return;
    this.#capacity = capacity;
    this.#byPreset.clear();
    for (let index = 0; index < this.#list.length; index++) {
      const old = this.#list[index];
      this.#disposeMesh(old);
      const replacement = this.#create(old.shape, old.material);
      this.#list[index] = replacement;
      this.#meshes.set(`${old.shape}:${old.material}`, replacement);
    }
  }

  /**
   * Each Frame: upload new records and place every mesh at `−origin`, where `origin` is the
   * point the records' positions are relative to, in render space. Since M13 the particle system
   * keeps records relative to the Floating Origin ({@link ParticleMeshes.shiftOrigin}) and passes
   * zero. Allocation-free.
   */
  upload(origin: Readonly<Vec3>): void {
    for (let index = 0; index < this.#list.length; index++) {
      const particles = this.#list[index];
      particles.upload();
      particles.mesh.position.set(-origin.x, -origin.y, -origin.z);
    }
  }

  /**
   * Floating Origin Recenter (M13 §6.3, REN-07): every ring's records move by (old origin − new
   * origin), so live world-space particles keep their World Position in render space.
   */
  shiftOrigin(dx: number, dy: number, dz: number): void {
    for (let index = 0; index < this.#list.length; index++) {
      this.#list[index].ring.shift(dx, dy, dz);
    }
  }

  /** Removes every mesh and frees the geometries. */
  dispose(): void {
    for (const mesh of this.#list) this.#disposeMesh(mesh);
    this.#list.length = 0;
    this.#meshes.clear();
    this.#byPreset.clear();
    for (const geometry of this.#geometries.values()) geometry.dispose();
    this.#geometries.clear();
  }

  #create(shape: ParticleShape, material: ParticleMaterial): ParticleMesh {
    let geometry = this.#geometries.get(shape);
    if (geometry === undefined) {
      geometry = createParticleGeometry(this.#three as unknown as ThreeModule, shape);
      this.#geometries.set(shape, geometry);
    }
    const mesh = new ParticleMesh(
      this.#three,
      geometry,
      this.#materials,
      shape,
      material,
      this.#capacity,
    );
    this.#scene.add(mesh.mesh as never);
    return mesh;
  }

  #disposeMesh(particles: ParticleMesh): void {
    particles.mesh.removeFromParent();
    particles.mesh.geometry.dispose();
    this.#materials.release(particles.mesh.material);
  }
}

function material(
  family: MaterialKeyParts["family"],
  kind: MaterialKeyParts["kind"],
): MaterialKeyParts {
  return {
    family,
    colorRef: "#FFFFFF",
    roleClass: "environment",
    parallaxLayer: -1,
    rimScale: 1,
    kind,
  };
}
