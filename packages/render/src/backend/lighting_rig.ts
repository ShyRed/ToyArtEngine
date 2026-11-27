/**
 * Key, hemisphere and ambient lights from the Style Preset; capped point and spot lights.
 *
 * - The key light is a `DirectionalLight` whose direction comes from `keyLightDirection` relative to
 *   the camera yaw. Its shadow camera follows the aim point and covers the visible ground plus 4 m
 *   (principles.md §4), with the map size from the Quality Preset (0 = shadows off).
 * - Hemisphere and ambient lights are fixed from `style.lighting`.
 * - `light` Entities map to `PointLight`/`SpotLight` through query hooks. Each Frame only the
 *   `maxLocalLights` nearest to the camera aim are visible (`selectNearestLights`).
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
import type { StylePreset } from "@toyart/style";
import "../components.ts";
import { keyLightDirection, selectNearestLights } from "../lighting/light_params.ts";
import type { QualitySettings } from "../quality.ts";
import type { ColorResolver } from "./color_resolver.ts";
import { placeObject } from "./render_sync.ts";
import type {
  DirectionalLight,
  HemisphereLight,
  Light,
  Object3D,
  PointLight,
  SpotLight,
  ThreeModule,
} from "./three_types.ts";
import { KEY_LIGHT_FLAG } from "./toon_material.ts";

/** Distance of the key light from its target along its direction, meters. */
const KEY_LIGHT_DISTANCE = 60;
/** Extra shadow coverage around the visible area (principles.md §4). */
const SHADOW_MARGIN = 4;
/** Shadow map size of local lights that cast shadows. */
const LOCAL_SHADOW_MAP_SIZE = 512;

type LightEntity = EntityWith<"transform" | "light">;

interface LocalLightSlot {
  readonly id: EntityId;
  readonly entity: LightEntity;
  /** Index in the dense arrays. */
  index: number;
  kind: "point" | "spot";
  object: PointLight | SpotLight;
  /** The color field and style version the light color was last resolved for. */
  color: string;
  styleVersion: number;
  /** Where the spot light points (unused by point lights). */
  readonly target: Object3D;
}

/** Inputs of one `render.lights` run. */
export interface LightsFrame {
  readonly style: Readonly<StylePreset>;
  readonly styleVersion: number;
  readonly cameraYawDeg: number;
  /** The camera aim point (float64 World Position). */
  readonly aim: Readonly<Vec3>;
  /** Visible ground extent at the current zoom, used to fit the shadow camera. */
  readonly visibleHalfExtent: number;
  readonly origin: Readonly<Vec3>;
}

/** The lights of one backend. */
export class LightingRig {
  readonly key: DirectionalLight;
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #scene: Object3D;
  readonly #colors: ColorResolver;
  readonly #quality: QualitySettings;
  readonly #hemisphere: HemisphereLight;
  readonly #ambient: Light;
  readonly #slots: LocalLightSlot[] = [];
  readonly #positions: Vec3[] = [];
  readonly #byId = new Map<EntityId, LocalLightSlot>();
  readonly #nearest: Int32Array;
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #direction: Vec3 = vec3.create();
  readonly #scratch: Vec3 = vec3.create();
  #style: Readonly<StylePreset> | null = null;
  #shadowHalfExtent = 0;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Object3D,
    colors: ColorResolver,
    quality: QualitySettings,
  ) {
    this.#three = three;
    this.#world = world;
    this.#scene = scene;
    this.#colors = colors;
    this.#quality = quality;
    this.#nearest = new Int32Array(Math.max(1, quality.maxLocalLights));

    this.key = new three.DirectionalLight();
    this.key.name = "toyart:keyLight";
    this.key.userData[KEY_LIGHT_FLAG] = true;
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.mapSize.x = Math.max(quality.shadowMapSize, 1);
    this.key.shadow.mapSize.y = Math.max(quality.shadowMapSize, 1);
    const shadowCamera = this.key.shadow.camera;
    shadowCamera.near = 0.5;
    shadowCamera.far = KEY_LIGHT_DISTANCE * 2;
    this.#hemisphere = new three.HemisphereLight();
    this.#hemisphere.name = "toyart:hemisphereLight";
    this.#ambient = new three.AmbientLight();
    this.#ambient.name = "toyart:ambientLight";
    scene.add(this.key, this.key.target, this.#hemisphere, this.#ambient);
  }

  /** Subscribes to `light` Entities. Call outside phases. */
  start(style: Readonly<StylePreset>): void {
    this.applyStyle(style);
    const query = this.#world.query({ with: ["transform", "light"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** Rig constants from `style.lighting` (called when `style.version` changes). */
  applyStyle(style: Readonly<StylePreset>): void {
    this.#style = style;
    const lighting = style.lighting;
    this.key.color.setStyle(lighting.key.color);
    this.key.intensity = lighting.key.intensity;
    this.key.castShadow = lighting.shadows.enabled && this.#quality.shadowMapSize > 0;
    this.key.shadow.radius = lighting.shadows.softnessTexels;
    this.#hemisphere.color.setStyle(lighting.hemisphere.sky);
    this.#hemisphere.groundColor.setStyle(lighting.hemisphere.ground);
    this.#hemisphere.intensity = lighting.hemisphere.intensity;
    this.#ambient.color.setStyle(lighting.ambient.color);
    this.#ambient.intensity = lighting.ambient.intensity;
  }

  /** `render.lights`: aims the key light and picks the visible local lights. */
  update(frame: LightsFrame): void {
    const style = frame.style;
    keyLightDirection(this.#direction, style.lighting.key, frame.cameraYawDeg);
    vec3.addScaled(this.#scratch, frame.aim, this.#direction, KEY_LIGHT_DISTANCE);
    placeObject(this.key, this.#scratch, frame.origin);
    placeObject(this.key.target, frame.aim, frame.origin);

    const halfExtent = Math.ceil(frame.visibleHalfExtent + SHADOW_MARGIN);
    if (halfExtent !== this.#shadowHalfExtent) {
      this.#shadowHalfExtent = halfExtent;
      const camera = this.key.shadow.camera;
      camera.left = -halfExtent;
      camera.right = halfExtent;
      camera.top = halfExtent;
      camera.bottom = -halfExtent;
      camera.updateProjectionMatrix();
    }

    this.#updateLocalLights(frame);
  }

  /** Removes and disposes every light (shadow maps included) and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const slot of this.#slots) {
      slot.object.removeFromParent();
      slot.object.dispose();
      slot.target.removeFromParent();
    }
    this.#slots.length = 0;
    this.#positions.length = 0;
    this.#byId.clear();
    this.key.removeFromParent();
    this.key.target.removeFromParent();
    this.key.dispose();
    this.#hemisphere.removeFromParent();
    this.#hemisphere.dispose();
    this.#ambient.removeFromParent();
    this.#ambient.dispose();
  }

  #updateLocalLights(frame: LightsFrame): void {
    const slots = this.#slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      vec3.copy(this.#positions[index], slot.entity.transform.position);
      slot.object.visible = false;
    }
    const count = selectNearestLights(
      this.#nearest,
      this.#positions,
      frame.aim,
      this.#quality.maxLocalLights,
    );
    for (let rank = 0; rank < count; rank++) {
      const slot = slots[this.#nearest[rank]];
      this.#syncLight(slot, frame);
      slot.object.visible = true;
    }
  }

  #syncLight(slot: LocalLightSlot, frame: LightsFrame): void {
    const data = slot.entity.light;
    if (data.kind !== slot.kind) {
      this.#replaceObject(slot, data.kind);
      slot.styleVersion = -1;
    }
    const object = slot.object;
    if (data.color !== slot.color || frame.styleVersion !== slot.styleVersion) {
      // Resolve (and parse) the color only when it changes; this runs every Frame otherwise.
      object.color.setStyle(this.#colors.resolve(frame.style, data.color));
      slot.color = data.color;
      slot.styleVersion = frame.styleVersion;
    }
    object.intensity = data.intensity;
    object.distance = data.range;
    object.decay = 2;
    object.castShadow = data.castShadow && this.#quality.shadowMapSize > 0;
    const transform = slot.entity.transform;
    placeObject(object, transform.position, frame.origin);
    if (slot.kind === "spot") {
      const spot = object as SpotLight;
      spot.angle = degToRad(data.angleDeg);
      spot.penumbra = 0.3;
      // Spot lights shine along the Entity's forward axis (-Z rotated by transform.rotation).
      vec3.applyQuat(this.#scratch, vec3.set(this.#scratch, 0, 0, -1), transform.rotation);
      vec3.add(this.#scratch, transform.position, this.#scratch);
      placeObject(slot.target, this.#scratch, frame.origin);
    }
  }

  #createObject(kind: "point" | "spot", target: Object3D): PointLight | SpotLight {
    if (kind === "point") return new this.#three.PointLight();
    const spot = new this.#three.SpotLight();
    spot.target = target;
    return spot;
  }

  #replaceObject(slot: LocalLightSlot, kind: "point" | "spot"): void {
    slot.object.removeFromParent();
    slot.object.dispose(); // three frees a light's shadow map only in dispose()
    slot.kind = kind;
    slot.object = this.#createObject(kind, slot.target);
    this.#configureShadow(slot.object);
    this.#scene.add(slot.object);
  }

  #configureShadow(object: Light): void {
    object.shadow.mapSize.x = LOCAL_SHADOW_MAP_SIZE;
    object.shadow.mapSize.y = LOCAL_SHADOW_MAP_SIZE;
    object.shadow.bias = -0.0005;
  }

  #add(entity: LightEntity): void {
    if (this.#byId.has(entity.id) || this.#style === null) return;
    const target = new this.#three.Object3D();
    const kind = entity.light.kind;
    const slot: LocalLightSlot = {
      id: entity.id,
      entity,
      index: this.#slots.length,
      kind,
      object: this.#createObject(kind, target),
      target,
      color: "",
      styleVersion: -1,
    };
    slot.object.name = `entityLight:${entity.id}`;
    slot.object.visible = false;
    this.#configureShadow(slot.object);
    this.#slots.push(slot);
    this.#positions.push(vec3.copy(vec3.create(), entity.transform.position));
    this.#byId.set(entity.id, slot);
    this.#scene.add(slot.object, target);
  }

  #remove(id: EntityId): void {
    const slot = this.#byId.get(id);
    if (slot === undefined) return;
    this.#byId.delete(id);
    const lastSlot = this.#slots.pop();
    const lastPosition = this.#positions.pop();
    if (lastSlot !== undefined && lastSlot !== slot && lastPosition !== undefined) {
      this.#slots[slot.index] = lastSlot;
      this.#positions[slot.index] = lastPosition;
      lastSlot.index = slot.index;
    }
    slot.object.removeFromParent();
    slot.object.dispose(); // three frees a light's shadow map only in dispose()
    slot.target.removeFromParent();
  }
}
