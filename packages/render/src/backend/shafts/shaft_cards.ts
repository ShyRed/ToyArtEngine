/**
 * Shaft Cards (REN-34; M21 contract §6.3): every `shaftCard` Entity is one instance of **one**
 * instanced additive mesh (one draw, one pipeline). Drawn at `low` and `medium`
 * (`lightShafts: "cards"`); at `high` and `ultra` the instance count is 0 and the god-ray stage
 * draws the shafts instead. Placement in `shaft_card_layout.ts`.
 *
 * ```text
 * along  = smoothstep(0, 0.15, uv.y) · mix(0.35, 1, uv.y) · (1 − smoothstep(0.85, 1, uv.y))
 * edge   = smoothstep(0, 0.4, min(uv.x, 1 − uv.x))
 * fade   = saturate((viewZ(fragment) − viewZ(scene behind)) / DEPTH_FADE_M)   soft against geometry
 * color  = shafts.color · shafts.strength · CARD_GAIN · instanceStrength · along · edge · fade
 * ```
 *
 * Additive, no depth write, no fog, no shadows. Every style input is a uniform and the per-card
 * strength an instance attribute, so Moods and Levels never rebuild it (I2). Capacity grows by
 * doubling (a new instanced mesh with the same material: no new pipeline). Allocation-free per
 * Frame at a steady card count.
 *
 * @module
 */

import { type EntityWith, type Vec3, vec3, type World } from "@toyart/core";
import {
  type InstancedBufferAttribute,
  type InstancedMesh,
  toyThree,
} from "../materials/toy_three.ts";
import type {
  BufferGeometry,
  MeshBasicNodeMaterial,
  Scene,
  ThreeModule,
  Tsl,
  TslInput,
  TslNode,
  TslUniform,
} from "../three_types.ts";
import { rotatedUp, SHAFT_MATRIX_FLOATS, writeShaftCardMatrix } from "./shaft_card_layout.ts";
import "../../components/shaft_card.ts"; // declares the shaftCard Component type

/** Soft fade against the geometry behind a card, m (TUNED). */
export const SHAFT_DEPTH_FADE_M = 1.5;
/** Brightness of a card at `shafts.strength` 1 (TUNED). */
export const SHAFT_CARD_GAIN = 0.35;
/** Instances allocated at first (grows by doubling). */
const INITIAL_CAPACITY = 16;
/** Per-instance strength attribute. */
const STRENGTH_ATTRIBUTE = "shaftStrength";

/** An Entity with a Shaft Card. */
export type ShaftCardEntity = EntityWith<"transform" | "shaftCard">;

/** The TSL members the card graph uses beyond `Tsl` (three 0.187 `TSL`). */
interface ShaftTsl extends Tsl {
  viewportDepthTexture(): TslNode;
  perspectiveDepthToViewZ(depth: TslInput, near: TslInput, far: TslInput): TslNode;
  readonly cameraNear: TslNode;
  readonly cameraFar: TslNode;
}

/** The uniforms of the card material (one set per backend). */
export interface ShaftCardUniforms {
  /** Linear `shafts.color × shafts.strength × SHAFT_CARD_GAIN`. */
  readonly color: TslUniform<{ r: number; g: number; b: number }>;
}

/** What one Frame's update needs. */
export interface ShaftCardFrame {
  /** True at `low` and `medium` (`lightShafts: "cards"`). */
  readonly cards: boolean;
  /** Unit direction toward the key light (world). */
  readonly toLight: Readonly<Vec3>;
  /** Camera position in render space (relative to the Floating Origin). */
  readonly camera: Readonly<Vec3>;
  /** The Floating Origin (World Positions of the cards are relative to it). */
  readonly origin: Readonly<Vec3>;
}

/** The Shaft Cards of one backend (see the module doc). */
export class ShaftCards {
  readonly uniforms: ShaftCardUniforms;
  readonly #three: ThreeModule;
  readonly #scene: Scene;
  readonly #entities: readonly ShaftCardEntity[];
  readonly #material: MeshBasicNodeMaterial;
  #mesh: InstancedMesh | null = null;
  #strengths: Float32Array = new Float32Array(0);
  #strengthAttribute: InstancedBufferAttribute | null = null;
  #capacity = 0;
  readonly #axis: Vec3 = vec3.create();
  readonly #position: Vec3 = vec3.create();
  readonly #toCamera: Vec3 = vec3.create();

  constructor(three: ThreeModule, world: World, scene: Scene) {
    this.#three = three;
    this.#scene = scene;
    this.#entities = world.query({ with: ["transform", "shaftCard"] }).entities;
    const tsl = three.TSL as unknown as ShaftTsl;
    this.uniforms = {
      color: tsl.uniform(new three.Color("#000000")).setName("toyart_shaft_color") as never,
    };
    this.#material = cardMaterial(three, tsl, this.uniforms);
  }

  /** Instances drawn this Frame. */
  get count(): number {
    return this.#mesh?.count ?? 0;
  }

  /** The World Entities with a card (live query; the motes read it). */
  get entities(): readonly ShaftCardEntity[] {
    return this.#entities;
  }

  /** Places every card for this Frame (count 0 when the Quality draws god rays). */
  update(frame: Readonly<ShaftCardFrame>): void {
    const entities = this.#entities;
    const count = frame.cards ? entities.length : 0;
    if (count > this.#capacity) this.#grow(count);
    const mesh = this.#mesh;
    if (mesh === null) return;
    mesh.count = count;
    if (count === 0) return;
    const matrices = mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const entity = entities[i];
      const card = entity.shaftCard;
      const { position, rotation } = entity.transform;
      const axis = this.#axis;
      if (card.alignToLight) vec3.copy(axis, frame.toLight);
      else rotatedUp(rotation, axis);
      this.#position.x = position.x - frame.origin.x;
      this.#position.y = position.y - frame.origin.y;
      this.#position.z = position.z - frame.origin.z;
      this.#toCamera.x = frame.camera.x - this.#position.x;
      this.#toCamera.y = frame.camera.y - this.#position.y;
      this.#toCamera.z = frame.camera.z - this.#position.z;
      writeShaftCardMatrix(
        matrices,
        i * SHAFT_MATRIX_FLOATS,
        this.#position,
        axis,
        this.#toCamera,
        card.size.x,
        card.size.y,
      );
      this.#strengths[i] = card.strength;
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (this.#strengthAttribute !== null) this.#strengthAttribute.needsUpdate = true;
  }

  dispose(): void {
    this.#mesh?.removeFromParent();
    this.#mesh?.geometry.dispose();
    this.#mesh?.dispose();
    this.#mesh = null;
    this.#material.dispose();
  }

  /** A mesh with room for at least `count` cards (doubling). */
  #grow(count: number): void {
    let capacity = Math.max(this.#capacity, INITIAL_CAPACITY);
    while (capacity < count) capacity *= 2;
    const three = toyThree(this.#three);
    const strengths = new Float32Array(capacity);
    const geometry = cardGeometry(this.#three);
    const attribute = new three.InstancedBufferAttribute(strengths, 1);
    geometry.setAttribute(STRENGTH_ATTRIBUTE, attribute);
    const mesh = new three.InstancedMesh(geometry, this.#material, capacity);
    mesh.name = "toyart:shaftCards";
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    if (this.#mesh !== null) {
      this.#mesh.removeFromParent();
      this.#mesh.geometry.dispose();
      this.#mesh.dispose();
    }
    this.#scene.add(mesh);
    this.#mesh = mesh;
    this.#strengths = strengths;
    this.#strengthAttribute = attribute;
    this.#capacity = capacity;
  }
}

/** The unit quad: x ∈ [−0.5, 0.5], y ∈ [0, 1], facing +z. */
function cardGeometry(three: ThreeModule): BufferGeometry {
  const geometry = new three.BufferGeometry();
  const positions = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
  geometry.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new three.Float32BufferAttribute(uvs, 2));
  return geometry;
}

/** The additive card material (see the module doc). */
function cardMaterial(
  three: ThreeModule,
  tsl: ShaftTsl,
  u: ShaftCardUniforms,
): MeshBasicNodeMaterial {
  const toy = toyThree(three);
  const material = new toy.MeshBasicNodeMaterial();
  material.name = "toyart:shaftCard";
  const uv = tsl.uv();
  const along = tsl.smoothstep(0, 0.15, uv.y)
    .mul(tsl.mix(0.35, 1, uv.y))
    .mul(tsl.smoothstep(0.85, 1, uv.y).oneMinus());
  const edge = tsl.smoothstep(0, 0.4, tsl.min(uv.x, uv.x.oneMinus()));
  const sceneZ = tsl.perspectiveDepthToViewZ(
    tsl.viewportDepthTexture().x,
    tsl.cameraNear,
    tsl.cameraFar,
  );
  const fade = tsl.positionView.z.sub(sceneZ).div(SHAFT_DEPTH_FADE_M).saturate();
  const strength = tsl.attribute(STRENGTH_ATTRIBUTE, "float");
  material.colorNode = (u.color as unknown as TslNode).mul(strength).mul(along).mul(edge).mul(fade);
  material.transparent = true;
  material.depthWrite = false;
  material.fog = false;
  material.toneMapped = false;
  material.side = toy.DoubleSide;
  (material as unknown as { blending: number }).blending =
    (three as unknown as { AdditiveBlending: number }).AdditiveBlending;
  return material;
}
