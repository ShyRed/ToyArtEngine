/**
 * The light pool (M03 contract §7.7, invariant U8; `LightPoolApi` of §17.2): `maxLocalLights` point
 * lights and `maxSpotLights` spot lights live in the scene from renderer start and are recreated
 * only by {@link LightPool.resize} (Quality switches). Each Frame the nearest `light` Entities of
 * each kind to the camera aim are assigned to the slots; unused slots get intensity 0. A `light`
 * Entity spawning or despawning never changes the light count, so it never rebuilds lit materials.
 * A kind without slots on the current Quality Preset (spots on `low`) is not drawn.
 *
 * Pool lights never cast shadows: toggling `castShadow` builds the shadow material of every
 * caster (§0.1), which only a Quality switch may do (`light.castShadow` is ignored in M03).
 *
 * @module
 */

import {
  degToRad,
  type EntityId,
  type EntityWith,
  type Unsubscribe,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import "../components.ts";
import { selectNearestLights } from "../lighting/light_params.ts";
import type { ColorResolver, ColorSource } from "./color_resolver.ts";
import { placeObject } from "./render_sync.ts";
import type { LightPoolApi } from "./seams.ts";
import type { SyncFrame } from "./render_sync_types.ts";
import type { Object3D, PointLight, SpotLight, ThreeModule } from "./three_types.ts";

/** An Entity the pool can light. */
export type LightEntity = EntityWith<"transform" | "light">;

interface LightRecord {
  readonly id: EntityId;
  readonly entity: LightEntity;
  /** Copy of the Entity position for the nearest-light search. */
  readonly position: Vec3;
  color: ColorSource;
  index: number;
}

const scratch: Vec3 = vec3.create();

/** The fixed light pool of one backend (see the module doc). */
export class LightPool implements LightPoolApi {
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #scene: Object3D;
  readonly #colors: ColorResolver;
  readonly #records: LightRecord[] = [];
  readonly #byId = new Map<EntityId, LightRecord>();
  readonly #unsubscribe: Unsubscribe[] = [];
  #points: PointLight[] = [];
  #spots: SpotLight[] = [];
  #nearest = new Int32Array(1);
  /** Per-kind candidate lists, refilled every Frame (capacity kept). */
  readonly #candidatePositions: Vec3[] = [];
  readonly #candidates: LightRecord[] = [];

  constructor(
    three: ThreeModule,
    world: World,
    scene: Object3D,
    colors: ColorResolver,
    maxLocalLights: number,
    maxSpotLights: number,
  ) {
    this.#three = three;
    this.#world = world;
    this.#scene = scene;
    this.#colors = colors;
    this.resize(maxLocalLights, maxSpotLights);
  }

  /** Point and spot lights in the scene (constant between Quality switches). */
  get lightCount(): number {
    return this.#points.length + this.#spots.length;
  }

  /** The pool's point lights (tests). */
  get points(): readonly PointLight[] {
    return this.#points;
  }

  /** The pool's spot lights (tests). */
  get spots(): readonly SpotLight[] {
    return this.#spots;
  }

  /** Subscribes to `light` Entities (existing ones are added at once). Call outside phases. */
  start(): void {
    const query = this.#world.query({ with: ["transform", "light"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** Quality switch only (U8): recreate the pool with these slot counts. */
  resize(maxLocalLights: number, maxSpotLights: number): void {
    this.#disposeLights();
    const points = Math.max(0, Math.floor(maxLocalLights));
    const spots = Math.max(0, Math.floor(maxSpotLights));
    for (let index = 0; index < points; index++) {
      const light = new this.#three.PointLight();
      light.name = `toyart:poolPoint${index}`;
      light.intensity = 0;
      light.castShadow = false;
      light.decay = 2;
      this.#points.push(light);
      this.#scene.add(light);
    }
    for (let index = 0; index < spots; index++) {
      const light = new this.#three.SpotLight();
      light.name = `toyart:poolSpot${index}`;
      light.intensity = 0;
      light.castShadow = false;
      light.decay = 2;
      light.penumbra = 0.3;
      light.target = new this.#three.Object3D();
      this.#spots.push(light);
      this.#scene.add(light, light.target);
    }
    this.#nearest = new Int32Array(Math.max(1, points, spots));
  }

  /** Each Frame: assign the nearest light Entities to slots; unused slots get intensity 0. */
  assign(frame: SyncFrame): void {
    this.#assignKind("point", this.#points, frame);
    this.#assignKind("spot", this.#spots, frame);
  }

  /** Removes every pool light and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#disposeLights();
    this.#records.length = 0;
    this.#byId.clear();
  }

  #assignKind(kind: "point" | "spot", lights: readonly PointLight[], frame: SyncFrame): void {
    const positions = this.#candidatePositions;
    const candidates = this.#candidates;
    positions.length = 0;
    candidates.length = 0;
    for (let index = 0; index < this.#records.length; index++) {
      const record = this.#records[index];
      if (record.entity.light.kind !== kind) continue;
      vec3.copy(record.position, record.entity.transform.position);
      positions.push(record.position);
      candidates.push(record);
    }
    const count = selectNearestLights(this.#nearest, positions, frame.aim, lights.length);
    for (let slot = 0; slot < lights.length; slot++) {
      const light = lights[slot];
      if (slot >= count) {
        light.intensity = 0;
        continue;
      }
      this.#write(light, candidates[this.#nearest[slot]], frame);
    }
  }

  #write(light: PointLight, record: LightRecord, frame: SyncFrame): void {
    const data = record.entity.light;
    if (record.color.ref !== data.color) record.color = this.#colors.source(data.color);
    this.#colors.writeLinear(record.color, frame.style, frame.uniforms.framePalette, light.color);
    light.intensity = data.intensity;
    light.distance = data.range;
    const transform = record.entity.transform;
    placeObject(light, transform.position, frame.origin);
    if (data.kind === "spot") {
      const spot = light as SpotLight;
      spot.angle = degToRad(data.angleDeg);
      // Spot lights shine along the Entity's forward axis (-Z rotated by transform.rotation).
      vec3.applyQuat(scratch, vec3.set(scratch, 0, 0, -1), transform.rotation);
      vec3.add(scratch, transform.position, scratch);
      placeObject(spot.target, scratch, frame.origin);
    }
  }

  #add(entity: LightEntity): void {
    if (this.#byId.has(entity.id)) return;
    const record: LightRecord = {
      id: entity.id,
      entity,
      position: vec3.copy(vec3.create(), entity.transform.position),
      color: this.#colors.source(entity.light.color),
      index: this.#records.length,
    };
    this.#records.push(record);
    this.#byId.set(entity.id, record);
  }

  #remove(id: EntityId): void {
    const record = this.#byId.get(id);
    if (record === undefined) return;
    this.#byId.delete(id);
    const last = this.#records.pop();
    if (last !== undefined && last !== record) {
      this.#records[record.index] = last;
      last.index = record.index;
    }
  }

  #disposeLights(): void {
    for (const light of this.#points) {
      light.removeFromParent();
      light.dispose();
    }
    for (const light of this.#spots) {
      light.removeFromParent();
      light.target.removeFromParent();
      light.dispose();
    }
    this.#points = [];
    this.#spots = [];
  }
}
