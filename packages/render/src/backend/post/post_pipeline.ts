/**
 * The post graph of one Quality Preset (M03 contract §8.1, ADR 0035): one `RenderPipeline`
 * (`outputColorTransform = false`) built when the renderer starts and on Quality switches; nothing
 * else replaces its `outputNode` (U3). Effects a style turns off are weighted to 0 by uniforms;
 * effects a Quality Preset drops are absent from its graph.
 *
 * Stages: 0 scene pass (MRT `output`, `normal`, `emissive`, `floor` on medium/high; MSAA samples
 * from the preset) → 1 AO (medium/high) → 1b contact shadows (`ultra`, M21 §8.2) → 2 edge ink
 * (high) → 2b god rays (`high`/`ultra`, M21 §6.2) → 3 DoF (lite on low) → 4 bloom of the
 * `emissive` channel (medium/high) → 5 Neutral tone mapping → 6 sRGB encode → 7 FXAA or SMAA
 * (when the preset uses one, M21 §7) → 8 grade → 9 vignette → 10 grain → 11 floor toe. Since M18 (§13.7) the
 * grade also mixes the Screen Flash and applies the Luminance Guard, and a small probe quad
 * ({@link LuminanceProbe}) measures the mean lightness for the guard.
 *
 * @module
 */

import { type QualityLevel, qualitySettings } from "../../quality.ts";
import { type PostStages, postStages } from "../../post/post_params.ts";
import { HULL_ROLE_SETS } from "./hull_roles.ts";
import type { PostPipelineApi, RenderEffectsInfo } from "../seams.ts";
import type { RenderTarget, Scene, ThreeModule, WebGPURenderer } from "../three_types.ts";
import type {
  AoNode,
  PassNode,
  PostAddons,
  PostInput,
  PostNode,
  PostTsl,
  RenderPipeline,
} from "../three_types_post.ts";
import { buildAoStage } from "./ao_stage.ts";
import { buildBloomStage } from "./bloom_stage.ts";
import { buildDofStage } from "./dof_stage.ts";
import { buildFxaaStage } from "./fxaa_stage.ts";
import { buildContactShadowsStage } from "./contact_shadows_stage.ts";
import { buildGodRaysStage } from "./god_rays_stage.ts";
import { buildSmaaStage } from "./smaa_stage.ts";
import { buildGradeStage, buildToneMapAndEncode } from "./grade_stage.ts";
import type { PostUniforms } from "./post_uniforms.ts";
import { LuminanceProbe } from "../flash/luminance_probe.ts";
import { sceneCompileLock, type SceneCompileOptions } from "./scene_compile_lock.ts";
import { enterRenderKind, leaveRenderKind } from "../passes/render_pass_counter.ts";

/** Stage 2 (edge ink, §7.2, stream B): mixes ink into `color` where the MRT normal/depth break. */
export type EdgeInkStage = (input: {
  readonly color: PostNode;
  readonly normal: PostNode;
  readonly viewZ: PostNode;
  readonly weight: PostInput;
  readonly ink: PostInput;
}) => PostNode;

/** Everything a pipeline build needs. */
export interface PostPipelineOptions {
  readonly three: ThreeModule;
  readonly addons: PostAddons;
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: unknown;
  readonly level: QualityLevel;
  readonly backend: "webgpu" | "webgl2";
  readonly uniforms: PostUniforms;
  /** The shared `toyart_tickTime` uniform, written from the render clock (grain, U6, M21 §16). */
  readonly tickTime: PostInput;
  /**
   * The scene pass's `floor` MRT output (medium/high): toy materials write their shadow floor with
   * alpha 1, every other material alpha 0 (`createToyFloorOutput`, materials/material_class.ts).
   */
  readonly floorOutput: PostInput;
  /**
   * The scene pass's `normal` MRT output: the view normal, alpha 1 where a surface receives
   * contact shadows (`createToyNormalOutput`, materials/material_class.ts). Default
   * `normalView` (alpha 1 everywhere).
   */
  readonly normalOutput?: PostInput;
  /** Stage 2 on `high` (`createEdgeInkStage`, outline/edge_pass.ts). */
  readonly edgeInk: EdgeInkStage;
}

/** One Quality Preset's post graph (see the module doc). */
export class PostPipeline implements PostPipelineApi {
  readonly level: QualityLevel;
  readonly stages: PostStages;
  readonly effects: RenderEffectsInfo;
  /** The scene pass: Quality switches and captures compile through it (`compileAsync`, §8.5). */
  readonly scenePass: PassNode;
  /**
   * Since M18 (§13.7): the Luminance Guard's measurement quad of this graph (null when the three
   * module has no `QuadMesh`, as in recording stand-ins). The backend calls `measure` per Frame.
   */
  readonly probe: LuminanceProbe | null;
  readonly #renderer: WebGPURenderer;
  readonly #pipeline: RenderPipeline;
  readonly #uniforms: PostUniforms;
  readonly #aoNode: AoNode | null;
  readonly #disposables: { dispose(): void }[] = [];

  constructor(options: PostPipelineOptions) {
    const { three, addons, uniforms, level } = options;
    const tsl = three.TSL as unknown as PostTsl;
    this.level = level;
    this.#renderer = options.renderer;
    this.#uniforms = uniforms;
    this.stages = postStages(level, options.backend);
    const stages = this.stages;

    // Stage 0: the scene pass.
    const scenePass = tsl.pass(options.scene, options.camera, { samples: stages.samples });
    this.scenePass = scenePass;
    if (stages.mrt) {
      const mrt = tsl.mrt({
        output: tsl.output,
        normal: options.normalOutput ?? tsl.normalView,
        emissive: tsl.vec4(tsl.emissive, 1),
        floor: options.floorOutput, // toy materials: litReference · minBrightness (§6.3)
      });
      // Material blending per attachment: blob discs write floor alpha 0 and keep the surface's
      // floor below them; hulls write floor 0 at their own alpha and clear it (createToyFloorOutput).
      const blend = new three.BlendMode(three.MaterialBlending);
      mrt.setBlendMode("normal", blend).setBlendMode("emissive", blend).setBlendMode(
        "floor",
        blend,
      );
      scenePass.setMRT(mrt);
    }
    let color: PostNode = scenePass.getTextureNode("output");
    this.probe = LuminanceProbe.create(three, options.renderer, color, uniforms);

    // Stage 1: AO, floored against the `floor` channel.
    let aoNode: AoNode | null = null;
    if (stages.aoSamples > 0) {
      const ao = buildAoStage(
        tsl,
        addons,
        scenePass,
        options.camera,
        color,
        uniforms,
        stages.aoSamples,
      );
      color = ao.color;
      aoNode = ao.aoNode;
      this.#disposables.push(ao.aoNode);
    }
    this.#aoNode = aoNode;

    // Stage 1b (M21 §8.2): screen-space contact shadows (ultra).
    if (stages.contactShadows) {
      const contact = buildContactShadowsStage({
        tsl,
        color,
        scenePass,
        camera: options.camera,
        uniforms,
      });
      color = contact.color;
      this.#disposables.push(...contact.disposables);
    }

    // Stage 2: environment edge ink (high).
    const edgePass = stages.edgePass;
    if (edgePass) {
      color = options.edgeInk({
        color,
        normal: scenePass.getTextureNode("normal"),
        viewZ: scenePass.getViewZNode(),
        weight: uniforms.edgeWeight,
        ink: uniforms.ink,
      });
    }

    // Stage 2b (M21 §6.2): god rays (high, ultra).
    if (stages.godRayResolution > 0) {
      const godRays = buildGodRaysStage({
        tsl,
        color,
        viewZ: scenePass.getViewZNode(),
        uniforms,
        resolution: stages.godRayResolution,
      });
      color = godRays.color;
      this.#disposables.push(...godRays.disposables);
    }

    // Stage 3: DoF over fixed blur levels.
    const sharp = this.#ownTexture(tsl.convertToTexture(color), color);
    const dof = buildDofStage(tsl, addons, scenePass, sharp, uniforms, stages.dof);
    this.#disposables.push(...dof.blurs);
    color = dof.color;

    // Stage 4: bloom of the emissive channel.
    if (stages.bloomResolution > 0) {
      const bloom = buildBloomStage(
        tsl,
        addons,
        scenePass,
        color,
        uniforms,
        stages.bloomResolution,
      );
      color = bloom.color;
      this.#disposables.push(bloom.bloomNode);
    }

    // Stages 5–11.
    const encoded = buildToneMapAndEncode(tsl, three, color);
    let antialiased = encoded;
    if (stages.antialias === "fxaa") {
      antialiased = buildFxaaStage(
        addons,
        this.#ownTexture(tsl.convertToTexture(encoded), encoded),
      );
    } else if (stages.antialias === "smaa") {
      const smaa = buildSmaaStage(addons, this.#ownTexture(tsl.convertToTexture(encoded), encoded));
      antialiased = smaa.color;
      this.#disposables.push(...smaa.disposables);
    }
    const output = buildGradeStage(tsl, antialiased, uniforms, options.tickTime);

    this.#pipeline = new three.RenderPipeline(options.renderer, output);
    this.#pipeline.outputColorTransform = false;
    this.#disposables.push(scenePass);

    const quality = qualitySettings(level);
    this.effects = Object.freeze({
      ao: stages.aoSamples > 0,
      edgePass,
      bloom: stages.bloomResolution > 0,
      dof: stages.dof,
      antialias: stages.antialias === "none" ? "msaa4" : stages.antialias,
      outline: "hull",
      hullRoles: HULL_ROLE_SETS[quality.outlineRoles],
      shadowMapSize: quality.shadowMapSize,
    });
  }

  /**
   * `convertToTexture` creates a render-to-texture node (its own full-size render target) unless
   * its input already is a texture: such a node is disposed with this pipeline (Quality switches
   * would leak a drawing-buffer-sized target each otherwise).
   */
  #ownTexture(texture: PostNode, input: PostNode): PostNode {
    if (texture !== input) this.#disposables.push(texture as PostNode & { dispose(): void });
    return texture;
  }

  /** Per Frame, before rendering: node uniforms that are not shared (GTAO's own radius). */
  applyUniforms(): void {
    if (this.#aoNode !== null) this.#aoNode.radius.value = this.#uniforms.aoRadius;
  }

  /** Renders the graph to the canvas. */
  render(): void {
    this.applyUniforms();
    this.#renderer.setRenderTarget(null);
    this.#renderPipeline();
  }

  /** Renders the graph into `target` (captures and warm-ups; the caller sizes the canvas target). */
  renderTo(target: RenderTarget, _width: number, _height: number): void {
    this.applyUniforms();
    this.#renderer.setRenderTarget(target);
    try {
      this.#renderPipeline();
    } finally {
      this.#renderer.setRenderTarget(null);
    }
    this.probe?.warmUp(); // compiled with the graph (M18 §13.7)
  }

  /**
   * The graph's quad renders count as `post`; the scene passes inside them keep their own kind
   * (M24 §4.2).
   */
  #renderPipeline(): void {
    enterRenderKind(this.#renderer, "post");
    try {
      this.#pipeline.render();
    } finally {
      leaveRenderKind(this.#renderer);
    }
  }

  /** Resizes the drawing buffer (pass nodes follow it at their next render). */
  setSize(width: number, height: number, pixelRatio: number): void {
    this.#renderer.setPixelRatio(pixelRatio);
    this.#renderer.setSize(width, height, false);
  }

  /**
   * Compiles every visible render object in the scene pass's render context (§8.5 step 4), one
   * compile per renderer at a time ({@link sceneCompileLock}, M21 §9.1). `options.queueWork`
   * false marks a compile its caller awaits as its own step (a capture; M24 §3.4 note (CI)).
   */
  compile(options?: SceneCompileOptions): Promise<void> {
    const renderer = this.#renderer;
    return sceneCompileLock(renderer).run(() => this.scenePass.compileAsync(renderer), options);
  }

  dispose(): void {
    this.probe?.dispose();
    this.#pipeline.dispose();
    for (const disposable of this.#disposables.splice(0)) disposable.dispose();
  }
}
