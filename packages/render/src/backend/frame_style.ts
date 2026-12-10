/**
 * The Frame's style for the post graph, sky, fog and camera rigs (M03 contract §6.6, §7.5, §7.6,
 * §8.1, §8.2, §11.2): reads the interpolated Style Vector that `render.style` uploaded (stream B's
 * `StyleUniformsApi.frameVector`) into the pure parameter structs, and writes their uniforms right
 * before the post pipeline renders, together with the render-derived DoF focus (the Used Camera's
 * target: screen y measured from the top, view depth, and the z = 0 stage plane depth).
 *
 * Only `.value`s are written (U1, U2); nothing here allocates per Frame (U11).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import {
  cameraStyleFromVector,
  type CameraStyleValues,
  createCameraStyleValues,
} from "../camera/camera_params.ts";
import {
  createDofFocus,
  createDofParams,
  type DofFocus,
  dofParamsFromVector,
  stepDofFocus,
} from "../post/dof_params.ts";
import { createGradeParams, gradeParamsFromVector } from "../post/grade_params.ts";
import { createPostParams, postParamsFromVector } from "../post/post_params.ts";
import { createFogParams, fogParamsFromVector } from "../sky/fog_params.ts";
import { createSkyParams, skyParamsFromVector } from "../sky/sky_params.ts";
import type { FogNode } from "./fog_node.ts";
import {
  applyPostAccessibility,
  type PostAccessibilityKnobs,
  type PostUniforms,
  writePostUniforms,
} from "./post/post_uniforms.ts";
import type { SkyNode } from "./sky_node.ts";
import type { PerspectiveCamera } from "./three_types.ts";

/** The camera members the DoF focus reads (matrices current after `updateMatrixWorld`). */
type FocusCamera = Pick<
  PerspectiveCamera,
  "matrixWorld" | "matrixWorldInverse" | "projectionMatrix" | "updateMatrixWorld"
>;

/** The Frame's style for post, sky, fog and the rigs (see the module doc). */
export class FrameStyle {
  /** This Frame's camera numbers (the rigs read them in `render.camera`). */
  readonly camera: CameraStyleValues = createCameraStyleValues();
  readonly post = createPostParams();
  readonly grade = createGradeParams();
  readonly dof = createDofParams();
  readonly sky = createSkyParams();
  readonly fog = createFogParams();
  readonly focus: DofFocus = createDofFocus();
  readonly #savedFocus: DofFocus = createDofFocus();
  readonly #uniforms: PostUniforms;
  readonly #skyNode: SkyNode;
  readonly #fogNode: FogNode;
  readonly #knobs: { readonly accessibility?: Readonly<PostAccessibilityKnobs> } | undefined;
  #revision = -1;
  #vector: Readonly<Float64Array> | null = null;

  /**
   * `knobs` is the Renderer handle whose `accessibility` (M18 §13.1) scales DoF blur and bloom,
   * read every Frame; absent: no scaling.
   */
  constructor(
    uniforms: PostUniforms,
    sky: SkyNode,
    fog: FogNode,
    knobs?: { readonly accessibility?: Readonly<PostAccessibilityKnobs> },
  ) {
    this.#uniforms = uniforms;
    this.#knobs = knobs;
    this.#skyNode = sky;
    this.#fogNode = fog;
  }

  /**
   * After `render.style`: re-reads the parameters when the uploaded vector changed (`revision`
   * from the style uniforms). The camera numbers are read every call (a few dozen floats).
   */
  read(frameVector: Readonly<Float64Array>, revision: number): void {
    this.#vector = frameVector;
    cameraStyleFromVector(frameVector, this.camera);
    if (revision === this.#revision) return;
    this.#revision = revision;
    postParamsFromVector(frameVector, this.post);
    gradeParamsFromVector(frameVector, this.grade);
    dofParamsFromVector(frameVector, this.dof);
    fogParamsFromVector(frameVector, this.fog);
    this.#fogNode.apply(this.fog);
  }

  /**
   * Before the pipeline renders: the DoF focus from the camera (smoothed at 4/s over `dt`, snapped
   * when `snap`), the sky (its sun follows the camera yaw), and every post uniform.
   */
  apply(
    camera: FocusCamera,
    aim: Readonly<Vec3>,
    origin: Readonly<Vec3>,
    cameraYawDeg: number,
    dt: number,
    snap: boolean,
  ): void {
    this.applySky(cameraYawDeg);
    camera.updateMatrixWorld();
    measureFocus(camera, aim, origin, focusScratch);
    stepDofFocus(
      this.focus,
      focusScratch.screenY,
      focusScratch.depth,
      focusScratch.planeDepth,
      this.dof.styleCenter,
      dt,
      snap,
    );
    writePostUniforms(this.#uniforms, this.post, this.grade, this.dof, this.focus);
    applyPostAccessibility(this.#uniforms, this.#knobs?.accessibility);
  }

  /**
   * The sky parameters and sky uniforms of the uploaded style and `cameraYawDeg` (step one of
   * {@link apply}). The environment map calls it before its trigger in every Frame that runs it,
   * held and Level warm-up Frames included, which never reach `apply` (M24 implementation note
   * (CI) in §4.3). Allocation-free.
   */
  applySky(cameraYawDeg: number): void {
    const vector = this.#vector;
    if (vector === null) return;
    skyParamsFromVector(vector, cameraYawDeg, this.sky);
    this.#skyNode.apply(this.sky);
  }

  /** Keeps the focus state (deterministic capture, §11.6). */
  saveFocus(): void {
    Object.assign(this.#savedFocus, this.focus);
  }

  /** Restores the focus state {@link saveFocus} kept. */
  restoreFocus(): void {
    Object.assign(this.focus, this.#savedFocus);
  }
}

/** One Frame's measured focus inputs. */
interface FocusMeasure {
  /** Screen y of the target (0 = top), or null when it is behind the camera. */
  screenY: number | null;
  depth: number;
  planeDepth: number;
}

const focusScratch: FocusMeasure = { screenY: null, depth: 10, planeDepth: 10 };

/**
 * The target's screen y (0 at the top) and view depth, and the view depth of the z = 0 plane along
 * the view center (side-scroller stage plane; the target depth when the view is parallel to it).
 */
export function measureFocus(
  camera: Pick<PerspectiveCamera, "matrixWorld" | "matrixWorldInverse" | "projectionMatrix">,
  aim: Readonly<Vec3>,
  origin: Readonly<Vec3>,
  out: FocusMeasure,
): FocusMeasure {
  const v = camera.matrixWorldInverse.elements;
  const p = camera.projectionMatrix.elements;
  const x = aim.x - origin.x;
  const y = aim.y - origin.y;
  const z = aim.z - origin.z;
  const viewX = v[0] * x + v[4] * y + v[8] * z + v[12];
  const viewY = v[1] * x + v[5] * y + v[9] * z + v[13];
  const viewZ = v[2] * x + v[6] * y + v[10] * z + v[14];
  const clipY = p[1] * viewX + p[5] * viewY + p[9] * viewZ + p[13];
  const clipW = p[3] * viewX + p[7] * viewY + p[11] * viewZ + p[15];
  out.depth = Math.max(-viewZ, 0.01);
  out.screenY = clipW > 1e-6 ? (1 - clipY / clipW) * 0.5 : null;
  const m = camera.matrixWorld.elements;
  const cameraZ = m[14] + origin.z;
  const forwardZ = -m[10];
  out.planeDepth = forwardZ < -1e-4 ? Math.max(-cameraZ / forwardZ, 0.01) : out.depth;
  return out;
}
