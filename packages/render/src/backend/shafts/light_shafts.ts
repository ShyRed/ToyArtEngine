/**
 * Light shafts of one backend (REN-34; M21 contract §6.2, §6.3): once per drawn Frame, before the
 * main render, writes the god-ray uniforms (`high`, `ultra`), places the Shaft Cards (`low`,
 * `medium`; count 0 above) and hands the motes their inputs. Every path writes uniforms or
 * instance data only, so a Mood or `shafts.strength = 0` never rebuilds a graph (I2).
 *
 * The light direction is the sky's `sunDirection` (the same one the sky disc and the environment
 * map use), so the shafts follow the key light in `space: "camera"` as §6.2 asks.
 *
 * @module
 */

import type { Vec3, World } from "@toyart/core";
import type { QualitySettings } from "../../quality.ts";
import { type GodRayUniforms, godRayUniformsOf } from "../post/god_rays_stage.ts";
import type { PostUniforms } from "../post/post_uniforms.ts";
import { createGodRaySun, godRaySun } from "../post/god_rays_sun.ts";
import type { ParticleSystem } from "../particles/particle_system.ts";
import type { OrthographicCamera, PerspectiveCamera, Scene, ThreeModule } from "../three_types.ts";
import type { PostTsl } from "../three_types_post.ts";
import { createShaftParams, shaftParamsFromVector } from "./shaft_params.ts";
import { SHAFT_CARD_GAIN, ShaftCards } from "./shaft_cards.ts";
import { ShaftMotes } from "./shaft_motes.ts";

/** What the shafts read from the backend. */
export interface LightShaftsContext {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly postUniforms: PostUniforms;
  readonly particles: ParticleSystem;
}

/** The god rays, Shaft Cards and motes of one backend (see the module doc). */
export class LightShafts {
  readonly cards: ShaftCards;
  readonly motes: ShaftMotes;
  readonly #rays: GodRayUniforms;
  readonly #particles: ParticleSystem;
  readonly #params = createShaftParams();
  readonly #sun = createGodRaySun();
  #mode: QualitySettings["lightShafts"] = "cards";
  #godRays = false;

  constructor(context: LightShaftsContext) {
    this.#particles = context.particles;
    this.#rays = godRayUniformsOf(context.three.TSL as unknown as PostTsl, context.postUniforms);
    this.cards = new ShaftCards(context.three, context.world, context.scene);
    this.motes = new ShaftMotes(
      this.cards.entities,
      context.particles,
      context.world.resource("time").fixedDelta,
    );
    context.particles.extraEmitter = this.motes.emit;
  }

  /** A Quality switch: cards or god rays. */
  applyQuality(settings: QualitySettings): void {
    this.#mode = settings.lightShafts;
    this.#godRays = settings.lightShafts === "godRays" && settings.godRayResolution > 0;
  }

  /** Once per drawn Frame (allocation-free). `toLight` is the sky's unit sun direction. */
  beforeDraw(
    vector: Readonly<Float64Array>,
    toLight: Readonly<Vec3>,
    camera: PerspectiveCamera | OrthographicCamera,
  ): void {
    const params = shaftParamsFromVector(vector, this.#params);
    const view = camera.matrixWorldInverse.elements;
    const world = camera.matrixWorld.elements;
    const sun = godRaySun(view, camera.projectionMatrix.elements, toLight, this.#sun);

    const rays = this.#rays;
    rays.sunX.value = sun.x;
    rays.sunY.value = sun.y;
    rays.sunInView.value = sun.inView;
    rays.strength.value = this.#godRays ? params.strength : 0;
    rays.decay.value = params.decay;
    rays.length.value = params.length;
    rays.colorR.value = params.color.r;
    rays.colorG.value = params.color.g;
    rays.colorB.value = params.color.b;
    rays.farPlane.value = camera.far;

    const gain = params.strength * SHAFT_CARD_GAIN;
    const color = this.cards.uniforms.color.value;
    color.r = params.color.r * gain;
    color.g = params.color.g * gain;
    color.b = params.color.b * gain;
    const cameraAt = this.motes.inputs.camera;
    cameraAt.x = world[12];
    cameraAt.y = world[13];
    cameraAt.z = world[14];
    const cards = this.#mode === "cards";
    this.cards.update({
      cards: cards && params.strength > 0,
      toLight,
      camera: cameraAt,
      origin: this.motes.origin,
    });

    const inputs = this.motes.inputs;
    inputs.mode = params.strength <= 0 ? "off" : cards ? "cards" : "godRays";
    inputs.density = params.motes * params.strength;
    inputs.sunInView = sun.inView;
    inputs.velocityScale = params.moteVelocityScale;
    inputs.toLight.x = toLight.x;
    inputs.toLight.y = toLight.y;
    inputs.toLight.z = toLight.z;
    // Horizontal forward: −(third column of the camera's world matrix), flattened.
    const fx = -world[8], fz = -world[10];
    const length = Math.hypot(fx, fz);
    inputs.forward.x = length > 1e-6 ? fx / length : 0;
    inputs.forward.y = 0;
    inputs.forward.z = length > 1e-6 ? fz / length : -1;
  }

  dispose(): void {
    if (this.#particles.extraEmitter === this.motes.emit) this.#particles.extraEmitter = null;
    this.cards.dispose();
  }
}
