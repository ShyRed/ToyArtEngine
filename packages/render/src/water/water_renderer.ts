/**
 * Draws every `transform` + `water` Entity (REN-17, M13 contract §10.1): one grid per Entity with
 * its own toon water material (`water_material.ts`), created and removed by query hooks. Since
 * M23 (§6.6) a grid of more than `WATER_PATCH_SEGMENTS` cells per side is drawn as patches (one
 * mesh each, sharing the material and one patch geometry), so the patches out of the camera's view
 * are culled like any mesh; the waves read World Positions, so the patches join seamlessly.
 *
 * Per Frame ({@link WaterRenderer.update}), allocation-free on steady Frames:
 * - the grid sits at the Entity's World Position minus the Floating Origin; with `followCamera` its
 *   x and z snap to the 64 m grid under the camera (World Positions, `snapToWaterGrid`), so a sea
 *   follows the Player without its waves sliding (they are periodic in render space on the tile);
 * - a changed Component writes the uniforms; a changed `size` rebuilds the grid geometry, and so
 *   does a Quality whose grid cap differs (M23 §6.5: `low` draws a coarser, flat grid);
 * - the sky reflection follows the Quality level (`high` only) and the sky's horizon colour.
 *
 * The meshes never cast or receive shadows and are transparent, so three draws them after opaque
 * geometry. Water rotation and scale are ignored: the surface is always horizontal.
 *
 * @module
 */

import {
  type EntityId,
  type EntityWith,
  equalsData,
  type Unsubscribe,
  type Vec3,
  type World,
} from "@toyart/core";
import type { QualityLevel } from "../quality.ts";
import type {
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  Scene,
  ThreeModule,
  TslNode,
} from "../backend/three_types.ts";
import "./water_component.ts";
import { Water } from "./water_component.ts";
import {
  buildWaterMaterial,
  createWaterUniforms,
  type WaterTsl,
  type WaterUniforms,
  writeWaterUniforms,
} from "./water_material.ts";
import {
  drawnWaveHeight,
  reflectionStrength,
  snapToWaterGrid,
  waterGridSegments,
  waterPatchLayout,
} from "./water_params.ts";
import { probeTintNode } from "../backend/materials/environment_term.ts";

/** The three.js members water uses beyond the shared module type. */
interface WaterThree {
  readonly PlaneGeometry: new (
    width: number,
    height: number,
    widthSegments: number,
    heightSegments: number,
  ) => BufferGeometry;
  readonly MeshBasicNodeMaterial: new () => MeshBasicNodeMaterial;
}

type WaterEntity = EntityWith<"transform" | "water">;
type WaterData = WaterEntity["water"];

interface Surface {
  readonly entity: WaterEntity;
  /** One mesh per patch, row-major (one mesh for a grid of a single patch). */
  meshes: Mesh[];
  /** Each patch centre's offset from the grid centre (x, z), parallel to {@link meshes}. */
  offsets: Float64Array;
  readonly material: MeshBasicNodeMaterial;
  readonly uniforms: WaterUniforms;
  /** A copy of the Component the uniforms were written from. */
  snapshot: WaterData;
  /** Grid cells per side of the mesh (the Quality's cap, M23 §6.5). */
  segments: number;
}

/** What {@link WaterRenderer} draws with besides the three module. */
export interface WaterRendererOptions {
  readonly world: World;
  readonly scene: Scene;
  /** The shared `toyart_tickTime` uniform (U6). */
  readonly tickTime: TslNode;
  /** The sky colour the reflection mixes in (read every Frame). */
  readonly skyColor: () => Color;
}

/** The water surfaces of one backend (see the module doc). */
export class WaterRenderer {
  readonly #three: ThreeModule;
  readonly #options: WaterRendererOptions;
  readonly #surfaces = new Map<EntityId, Surface>();
  /** The values of `#surfaces`, walked every Frame. */
  readonly #list: Surface[] = [];
  readonly #unsubscribe: Unsubscribe[] = [];

  constructor(three: ThreeModule, options: WaterRendererOptions) {
    this.#three = three;
    this.#options = options;
  }

  /** Water surfaces drawn. */
  get count(): number {
    return this.#list.length;
  }

  /** The first patch mesh of an Entity's surface (tests, picking). */
  meshOf(id: EntityId): Mesh | undefined {
    return this.#surfaces.get(id)?.meshes[0];
  }

  /** Every patch mesh of an Entity's surface, row-major (tests). */
  meshesOf(id: EntityId): readonly Mesh[] {
    return this.#surfaces.get(id)?.meshes ?? [];
  }

  /** Subscribes to the water query (existing Entities get a surface at once). Outside phases. */
  start(): void {
    const query = this.#options.world.query({ with: ["transform", "water"] });
    for (const entity of query) this.#add(entity);
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** Places every surface for the Frame (camera and origin are World Positions). */
  update(camera: Readonly<Vec3>, origin: Readonly<Vec3>, level: QualityLevel): void {
    const sky = this.#options.skyColor();
    for (let index = 0; index < this.#list.length; index++) {
      const surface = this.#list[index];
      const { entity, uniforms } = surface;
      const water = entity.water;
      const segments = waterGridSegments(water.size, level);
      if (!equalsData(Water.fields, surface.snapshot, water) || segments !== surface.segments) {
        if (water.size !== surface.snapshot.size || segments !== surface.segments) {
          this.#resize(surface, water.size, segments);
        }
        surface.snapshot = structuredClone(water);
        writeWaterUniforms(uniforms, water);
        uniforms.waveHeight.value = drawnWaveHeight(water, segments);
      }
      uniforms.reflection.value = reflectionStrength(level, water.reflections);
      uniforms.skyColor.value.copy(sky);
      const position = entity.transform.position;
      const x = water.followCamera ? snapToWaterGrid(camera.x) : position.x;
      const z = water.followCamera ? snapToWaterGrid(camera.z) : position.z;
      const meshes = surface.meshes;
      const offsets = surface.offsets;
      for (let patch = 0; patch < meshes.length; patch++) {
        meshes[patch].position.set(
          x + offsets[patch * 2] - origin.x,
          position.y - origin.y,
          z + offsets[patch * 2 + 1] - origin.z,
        );
      }
    }
  }

  /** Removes every surface and frees its GPU resources. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    for (const id of [...this.#surfaces.keys()]) this.#remove(id);
  }

  #add(entity: WaterEntity): void {
    if (this.#surfaces.has(entity.id)) return;
    const three = this.#three;
    const extras = three as unknown as WaterThree;
    const tsl = three.TSL as unknown as WaterTsl;
    const material = new extras.MeshBasicNodeMaterial();
    material.name = "toyart:water";
    const uniforms = createWaterUniforms(tsl, () => new three.Color("#ffffff"));
    buildWaterMaterial(tsl, material, uniforms, this.#options.tickTime, probeTintNode(three));
    writeWaterUniforms(uniforms, entity.water);
    const segments = waterGridSegments(entity.water.size);
    uniforms.waveHeight.value = drawnWaveHeight(entity.water, segments);
    const surface: Surface = {
      entity,
      meshes: [],
      offsets: new Float64Array(0),
      material,
      uniforms,
      snapshot: structuredClone(entity.water),
      segments,
    };
    this.#build(surface, entity.water.size, segments);
    this.#surfaces.set(entity.id, surface);
    this.#list.push(surface);
  }

  /** Builds the surface's patch meshes for a grid of `size` m and `segments` cells per side. */
  #build(surface: Surface, size: number, segments: number): void {
    const three = this.#three;
    const { patchesPerSide, patchSegments } = waterPatchLayout(segments);
    const patchSize = size / patchesPerSide;
    const geometry = this.#geometry(patchSize, patchSegments);
    const meshes: Mesh[] = [];
    const offsets = new Float64Array(patchesPerSide * patchesPerSide * 2);
    for (let row = 0; row < patchesPerSide; row++) {
      for (let column = 0; column < patchesPerSide; column++) {
        const mesh = new three.Mesh(geometry, surface.material);
        mesh.name = `toyart:water:${surface.entity.id}`;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        this.#options.scene.add(mesh);
        const patch = meshes.length;
        offsets[patch * 2] = (column + 0.5) * patchSize - size / 2;
        offsets[patch * 2 + 1] = (row + 0.5) * patchSize - size / 2;
        meshes.push(mesh);
      }
    }
    surface.meshes = meshes;
    surface.offsets = offsets;
    surface.segments = segments;
  }

  /** Removes the surface's patch meshes and frees their shared geometry. */
  #unbuild(surface: Surface): void {
    for (const mesh of surface.meshes) mesh.removeFromParent();
    surface.meshes[0]?.geometry.dispose();
  }

  #remove(id: EntityId): void {
    const surface = this.#surfaces.get(id);
    if (surface === undefined) return;
    this.#surfaces.delete(id);
    const index = this.#list.indexOf(surface);
    if (index >= 0) {
      this.#list[index] = this.#list[this.#list.length - 1];
      this.#list.pop();
    }
    this.#unbuild(surface);
    surface.material.dispose();
  }

  #resize(surface: Surface, size: number, segments: number): void {
    this.#unbuild(surface);
    this.#build(surface, size, segments);
  }

  /** A horizontal grid of `size` metres with `segments` cells per side (normal +y), centred. */
  #geometry(size: number, segments: number): BufferGeometry {
    const extras = this.#three as unknown as WaterThree;
    return new extras.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2);
  }
}
