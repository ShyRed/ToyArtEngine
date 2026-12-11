/**
 * The lights of one backend (REN-10, REN-11; M03 contract §7.3, §7.7): key and back directional
 * lights, hemisphere and ambient light, all always in the scene and written from the Frame's
 * interpolated Style Vector, plus the fixed light pool for `light` Entities.
 *
 * - Key light: direction from `lighting.key.*` relative to the camera yaw, weighted by
 *   `w(lighting.key.space=camera)`; `castShadow = (quality.shadowMapSize > 0)`, set at start and on
 *   Quality switches only (U3); `shadow.intensity = w(lighting.shadows.enabled)` and
 *   `shadow.radius = softnessTexels`, so style turns shadows off without a rebuild. Its shadow
 *   camera covers the visible ground plus 4 m and is snapped to the shadow texel grid.
 * - Since M21 (§8.1): the key light's shadow mode (`setShadowMode`): no map, one fitted map or two
 *   cascades (`shadows/cascades.ts`), PCF or PCSS (`shadows/pcss_filter.ts`), changed only at
 *   start, on a Quality switch or a Level load. Bias defaults: `bias` −0.0002 and `normalBias`
 *   0.6 × the texel world size of the map (each cascade's own).
 * - Back light: `lighting.back.*` (intensity 0 when the preset has none), no shadow.
 * - Nothing here reads `style.preset`; style writes only colors, intensities, directions and the
 *   shadow's reference properties (§0.1: free).
 *
 * @module
 */

import { type Vec3, vec3, type World } from "@toyart/core";
import { styleChannel } from "@toyart/style";
import "../components.ts";
import { keyLightDirection } from "../lighting/light_params.ts";
import type { QualitySettings } from "../quality.ts";
import { createShadowFit, fitShadowCamera } from "../shadows/shadow_fit.ts";
import {
  sameShadowMode,
  SHADOW_DEPTH_BIAS,
  type ShadowMode,
  shadowNormalBias,
} from "../shadows/shadow_mode.ts";
import type { ColorResolver } from "./color_resolver.ts";
import { createCascades, type KeyLightCascades } from "./shadows/cascades.ts";
import type { CsmShadowNodeConstructor } from "./three_types_post.ts";
import { LightPool } from "./light_pool.ts";
import { KEY_LIGHT_FLAG } from "./materials/toy_lighting_model.ts";
import type { ShadowWithIntensity } from "./materials/toy_three.ts";
import { placeObject } from "./render_sync.ts";
import type { SyncFrame } from "./render_sync_types.ts";
import { writeLinearColor } from "./style_uniforms.ts";
import type {
  DirectionalLight,
  HemisphereLight,
  Light,
  Object3D,
  ThreeModule,
} from "./three_types.ts";

/** Distance of the directional lights from their target along their direction, meters. */
const LIGHT_DISTANCE = 60;

/**
 * Since M21 (§13): the key light's `userData` key of its direction in the Mood's own frame (a
 * `Vec3` toward the light from `lighting.key.*` with the camera yaw left out), written every
 * Frame. A camera-space key turns with the camera; Impostors compare this one, so orbiting the
 * camera never re-bakes them.
 */
export const KEY_MOOD_DIRECTION_USER_DATA = "toyartKeyMoodDirection";

/** What a shadow mode change builds with: three's cascade node class and the PCSS filter node. */
export interface ShadowNodeFactories {
  /** `CSMShadowNode` (null without the addon: cascades fall back to one fitted map). */
  readonly csm: CsmShadowNodeConstructor | null;
  /** The PCSS filter node (created once per renderer). */
  readonly pcss: () => unknown;
}

/** The shadow fields three reads beyond `LightShadow` (three 0.187). */
interface NodeShadow {
  shadowNode?: unknown;
  filterNode?: unknown;
}

/** Inputs of `render.lights` (the same Frame object as `render.sync`). */
export type LightsFrame = SyncFrame;

const CHANNEL = {
  keyColor: styleChannel("lighting.key.color"),
  keyIntensity: styleChannel("lighting.key.intensity"),
  keyElevation: styleChannel("lighting.key.elevationDeg"),
  keyAzimuth: styleChannel("lighting.key.azimuthDeg"),
  keyCameraSpace: styleChannel("lighting.key.space=camera"),
  backColor: styleChannel("lighting.back.color"),
  backIntensity: styleChannel("lighting.back.intensity"),
  backElevation: styleChannel("lighting.back.elevationDeg"),
  backAzimuth: styleChannel("lighting.back.azimuthDeg"),
  hemisphereSky: styleChannel("lighting.hemisphere.sky"),
  hemisphereGround: styleChannel("lighting.hemisphere.ground"),
  hemisphereIntensity: styleChannel("lighting.hemisphere.intensity"),
  ambientColor: styleChannel("lighting.ambient.color"),
  ambientIntensity: styleChannel("lighting.ambient.intensity"),
  shadowsEnabled: styleChannel("lighting.shadows.enabled"),
  softness: styleChannel("lighting.shadows.softnessTexels"),
};

/** A reusable direction input for `keyLightDirection` (camera space; the yaw carries the weight). */
const directionInput: Parameters<typeof keyLightDirection>[1] & {
  elevationDeg: number;
  azimuthDeg: number;
} = { space: "camera", elevationDeg: 0, azimuthDeg: 0, color: "#FFFFFF", intensity: 1 };

/** The lights of one backend (see the module doc). */
export class LightingRig {
  readonly key: DirectionalLight;
  readonly back: DirectionalLight;
  readonly hemisphere: HemisphereLight;
  readonly ambient: Light;
  /** The fixed pool of point and spot lights (§7.7). */
  readonly pool: LightPool;
  readonly #direction: Vec3 = vec3.create();
  /** The key direction without the camera yaw ({@link KEY_MOOD_DIRECTION_USER_DATA}). */
  readonly #moodDirection: Vec3 = vec3.create();
  readonly #scratch: Vec3 = vec3.create();
  readonly #fit = createShadowFit();
  #shadowMapSize: number;
  #shadowHalfExtent = 0;
  /** Since M23 (§5.2): `QualitySettings.shadowFarCasterTexels`, passed to the cascades. */
  #farCasterTexels: number;
  /** Since M21 (§8.1): the applied shadow mode (null until the first `setShadowMode`). */
  #mode: ShadowMode | null = null;
  #cascades: KeyLightCascades | null = null;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Object3D,
    colors: ColorResolver,
    quality: QualitySettings,
  ) {
    this.key = new three.DirectionalLight();
    this.key.name = "toyart:keyLight";
    this.key.userData[KEY_LIGHT_FLAG] = true;
    this.key.userData[KEY_MOOD_DIRECTION_USER_DATA] = this.#moodDirection;
    this.key.shadow.bias = SHADOW_DEPTH_BIAS;
    this.key.shadow.normalBias = 0; // set from the fitted map's texel size (§8.1)
    const shadowCamera = this.key.shadow.camera;
    shadowCamera.near = 0.5;
    shadowCamera.far = LIGHT_DISTANCE * 2;
    this.back = new three.DirectionalLight();
    this.back.name = "toyart:backLight";
    this.back.castShadow = false;
    this.back.intensity = 0;
    this.hemisphere = new three.HemisphereLight();
    this.hemisphere.name = "toyart:hemisphereLight";
    this.ambient = new three.AmbientLight();
    this.ambient.name = "toyart:ambientLight";
    scene.add(
      this.key,
      this.key.target,
      this.back,
      this.back.target,
      this.hemisphere,
      this.ambient,
    );
    this.pool = new LightPool(
      three,
      world,
      scene,
      colors,
      quality.maxLocalLights,
      quality.maxSpotLights,
    );
    this.#shadowMapSize = -1;
    this.#farCasterTexels = quality.shadowFarCasterTexels;
    this.#applyShadowMap(quality.shadowMapSize);
  }

  /** Subscribes the light pool to `light` Entities. Call outside phases. */
  start(): void {
    this.pool.start();
  }

  /**
   * Quality switch only (U3, U8): key shadow on/off and map size, light pool size; since M23 the
   * far cascade's caster threshold.
   */
  applyQuality(quality: QualitySettings): void {
    this.#farCasterTexels = quality.shadowFarCasterTexels;
    this.#applyShadowMap(quality.shadowMapSize);
    this.pool.resize(quality.maxLocalLights, quality.maxSpotLights);
  }

  /** The applied shadow mode (null before the first {@link setShadowMode}). */
  get shadowMode(): ShadowMode | null {
    return this.#mode;
  }

  /** True while the key light renders through two cascades. */
  get cascaded(): boolean {
    return this.#cascades !== null;
  }

  /**
   * Since M21 (§8.1): applies a shadow mode. Only at start, on a Quality switch or on a Level load
   * (inside the recompile-guard exemption): a changed mode rebuilds the key light's shadow nodes,
   * so every lit material rebuilds once. Returns false (and changes nothing) for the same mode.
   */
  setShadowMode(mode: ShadowMode, factories: ShadowNodeFactories): boolean {
    if (this.#mode !== null && sameShadowMode(this.#mode, mode)) return false;
    this.#mode = mode;
    const shadow = this.key.shadow as typeof this.key.shadow & NodeShadow;
    const filter = mode.filter === "pcss" ? factories.pcss() : null;
    // Frees the old shadow nodes (cascades included) and the map; the lights rebuild at the next
    // render with the new nodes (three 0.187 `AnalyticLightNode.disposeShadow`).
    this.key.dispose();
    this.#cascades = mode.maps === 2 && factories.csm !== null
      ? createCascades(factories.csm, this.key, filter)
      : null;
    shadow.shadowNode = this.#cascades?.node;
    shadow.filterNode = this.#cascades === null && filter !== null ? filter : undefined;
    this.#shadowMapSize = -1;
    this.#applyShadowMap(mode.size);
    return true;
  }

  /** `render.lights`: lights from the Frame's Style Vector, the shadow fit and the pool. */
  update(frame: LightsFrame): void {
    const vector = frame.uniforms.frameVector;
    const yaw = frame.cameraYawDeg * vector[CHANNEL.keyCameraSpace];

    writeLinearColor(vector, CHANNEL.keyColor, this.key.color);
    this.key.intensity = vector[CHANNEL.keyIntensity];
    const shadow = this.key.shadow as ShadowWithIntensity;
    shadow.intensity = vector[CHANNEL.shadowsEnabled];
    shadow.radius = vector[CHANNEL.softness];
    directionInput.elevationDeg = vector[CHANNEL.keyElevation];
    directionInput.azimuthDeg = vector[CHANNEL.keyAzimuth];
    keyLightDirection(this.#moodDirection, directionInput, 0);
    keyLightDirection(this.#direction, directionInput, yaw);
    fitShadowCamera(
      {
        aim: frame.aim,
        lightDirection: this.#direction,
        visibleHalfExtent: frame.visibleHalfExtent,
      },
      Math.max(this.#shadowMapSize, 0),
      this.#fit,
    );
    this.#place(this.key, this.#fit.center, frame);
    this.#fitShadowCamera(this.#fit.halfExtent);
    // M21 §8.1: style values, normal bias and splits per cascade; M23 §5.2: far caster threshold
    this.#cascades?.update(shadow, this.#farCasterTexels);

    writeLinearColor(vector, CHANNEL.backColor, this.back.color);
    this.back.intensity = vector[CHANNEL.backIntensity];
    directionInput.elevationDeg = vector[CHANNEL.backElevation];
    directionInput.azimuthDeg = vector[CHANNEL.backAzimuth];
    keyLightDirection(this.#direction, directionInput, yaw);
    this.#place(this.back, frame.aim, frame);

    writeLinearColor(vector, CHANNEL.hemisphereSky, this.hemisphere.color);
    writeLinearColor(vector, CHANNEL.hemisphereGround, this.hemisphere.groundColor);
    this.hemisphere.intensity = vector[CHANNEL.hemisphereIntensity];
    writeLinearColor(vector, CHANNEL.ambientColor, this.ambient.color);
    this.ambient.intensity = vector[CHANNEL.ambientIntensity];

    this.pool.assign(frame);
  }

  /** Removes and disposes every light (shadow maps included). */
  dispose(): void {
    this.pool.dispose();
    for (const light of [this.key, this.back]) {
      light.removeFromParent();
      light.target.removeFromParent();
      light.dispose();
    }
    this.hemisphere.removeFromParent();
    this.hemisphere.dispose();
    this.ambient.removeFromParent();
    this.ambient.dispose();
  }

  /** Places a directional light at `target + direction · 60` aiming at `target`. */
  #place(light: DirectionalLight, target: Readonly<Vec3>, frame: SyncFrame): void {
    vec3.addScaled(this.#scratch, target, this.#direction, LIGHT_DISTANCE);
    placeObject(light, this.#scratch, frame.origin);
    placeObject(light.target, target, frame.origin);
  }

  #fitShadowCamera(halfExtent: number): void {
    if (halfExtent === this.#shadowHalfExtent) return;
    this.#shadowHalfExtent = halfExtent;
    const camera = this.key.shadow.camera;
    camera.left = -halfExtent;
    camera.right = halfExtent;
    camera.top = halfExtent;
    camera.bottom = -halfExtent;
    camera.updateProjectionMatrix();
    this.#applyNormalBias();
  }

  /** 0.6 texel world sizes of the fitted map (§8.1). */
  #applyNormalBias(): void {
    this.key.shadow.normalBias = shadowNormalBias(
      2 * this.#shadowHalfExtent,
      Math.max(this.#shadowMapSize, 0),
    );
  }

  #applyShadowMap(size: number): void {
    if (size === this.#shadowMapSize) return;
    this.#shadowMapSize = size;
    this.key.castShadow = size > 0;
    this.key.shadow.mapSize.x = Math.max(size, 1);
    this.key.shadow.mapSize.y = Math.max(size, 1);
    // three frees and recreates the map at the new size only after dispose().
    this.key.shadow.dispose();
    this.#applyNormalBias();
  }
}
