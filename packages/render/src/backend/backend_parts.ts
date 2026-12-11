/**
 * The parts of one browser render backend (M03 §11.1), created together and disposed together:
 * the scene and the debug scene, the style uniforms, geometry and toy materials, render sync
 * (meshes, hulls, blob shadows), Paper Cutouts (with their hull outlines), particles and tufts, lights, the camera rig, the
 * sky and fog nodes, the post uniforms and Frame style, debug draw, capture targets and the render
 * counters. `browser_render_backend.ts` composes them into the render System bodies.
 *
 * @module
 */

import type { Vec3, World } from "@toyart/core";
import { usedCameraYawDeg } from "../camera/active_camera.ts";
import type { QualitySettings } from "../quality.ts";
import { CameraRig, type CameraRigOptions } from "./camera_rig.ts";
import { CaptureTargets } from "./capture_target.ts";
import { ColorResolver } from "./color_resolver.ts";
import { CutoutHulls } from "./cutouts/cutout_hulls.ts";
import { CutoutMeshes } from "./cutouts/cutout_meshes.ts";
import { DebugDrawLayer } from "./debug_draw_three.ts";
import { FogNode } from "./fog_node.ts";
import { FrameStyle } from "./frame_style.ts";
import { GeneratedContent } from "./generated/generated_content.ts";
import type { RevisedPaletteFrame } from "./generated/generated_drawables.ts";
import { createGeneratedVertexStage } from "./generated/generated_vertex.ts";
import { GeometryCache } from "./geometry_cache.ts";
import { LightingRig } from "./lighting_rig.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { ParticleSystem } from "./particles/particle_system.ts";
import { createParticleVertexStage } from "./particles/particle_vertex.ts";
import { createPostUniforms, type PostUniforms } from "./post/post_uniforms.ts";
import { type CountedRenderer, RenderCounters } from "./render_counters.ts";
import { markRenderKind } from "./passes/render_pass_tags.ts";
import { RenderSync } from "./render_sync.ts";
import { SkyNode } from "./sky_node.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { TickPhases } from "./tick_phases.ts";
import type { Scene, ThreeModule, WebGPURenderer } from "./three_types.ts";

/** Everything one backend draws with (see the module doc). */
export interface BackendParts {
  readonly scene: Scene;
  /** Debug draw lives in its own scene, drawn after the post pipeline (§11.5). */
  readonly debugScene: Scene;
  readonly counters: RenderCounters;
  readonly styleUniforms: StyleUniforms;
  /** Cloud scroll and emissive pulse phases, integrated per Tick (`tick_phases.ts`). */
  readonly phases: TickPhases;
  readonly geometries: GeometryCache;
  readonly materials: ToyMaterials;
  readonly colors: ColorResolver;
  readonly sync: RenderSync;
  readonly cutouts: CutoutMeshes;
  /** The cutouts' hull outlines (`paperCutout.outlinePx`). */
  readonly cutoutHulls: CutoutHulls;
  readonly particles: ParticleSystem;
  readonly lighting: LightingRig;
  readonly cameraRig: CameraRig;
  readonly sky: SkyNode;
  readonly fog: FogNode;
  readonly postUniforms: PostUniforms;
  readonly frameStyle: FrameStyle;
  readonly debugDraw: DebugDrawLayer;
  readonly captureTargets: CaptureTargets;
  /** Since M11: Recipe and Kit Grid content (instanced batches, Static Batches; §11). */
  readonly generated: GeneratedContent;
}

/** What {@link createBackendParts} needs besides the three module and the renderer. */
export interface BackendPartsOptions {
  readonly world: World;
  readonly settings: QualitySettings;
  readonly cameraPhysics?: CameraRigOptions["cameraPhysics"];
  readonly shake?: CameraRigOptions["shake"];
  /**
   * The World Position the view is drawn from, given the Camera Rig's: the editor's View Override
   * camera while it is set (M23 §6.2: Open World ring decor is kept around the view being drawn).
   * Default: the rig's position.
   */
  readonly viewPosition?: (rig: Readonly<Vec3>) => Readonly<Vec3>;
}

/** Creates every part (nothing subscribed to the World yet: see {@link startBackendParts}). */
export function createBackendParts(
  three: ThreeModule,
  renderer: WebGPURenderer,
  options: BackendPartsOptions,
): BackendParts {
  const { world, settings } = options;
  const counters = new RenderCounters(renderer as unknown as CountedRenderer, {
    transition: () => {
      const style = world.resource("style");
      return style.transitioning ? style.version : null;
    },
  });
  const scene = new three.Scene();
  scene.name = "toyart:scene";
  markRenderKind(scene, "scene"); // M24 §4.2
  scene.background = new three.Color("#000000");
  const debugScene = new three.Scene();
  debugScene.name = "toyart:debugScene";
  markRenderKind(debugScene, "debug");
  const colors = new ColorResolver();
  const styleUniforms = new StyleUniforms(three);
  const shared = styleUniforms.shared;
  const geometries = new GeometryCache(three);
  const phases = new TickPhases();
  const generatedStage = createGeneratedVertexStage(three);
  const materials = new ToyMaterials(three, shared, {
    materialClass: settings.materialClass,
    pulsePhases: phases.frame,
    particleStage: createParticleVertexStage(three),
    generatedStage: generatedStage.stage,
    colors,
  });
  const sync = new RenderSync(three, world, scene, geometries, materials, {
    shared,
    quality: settings,
    cameraPhysics: options.cameraPhysics,
  });
  const sky = new SkyNode(three, scene);
  sky.setOctaves(settings.skyCloudOctaves);
  const fog = new FogNode(three, scene);
  const postUniforms = createPostUniforms(three);
  const cutoutHulls = new CutoutHulls(
    three,
    (front) => materials.entryOf(front)?.handle.uniforms.baseColor.value,
  );
  // Followed Entities are drawn as meshes or glTF models (M04 §12.1).
  const cameraRig = new CameraRig(three, world, { slotOf: (id) => sync.drawnSlotOf(id) }, {
    cameraPhysics: options.cameraPhysics,
    shake: options.shake ?? { shakeScale: 1 },
  });
  return {
    scene,
    debugScene,
    counters,
    styleUniforms,
    phases,
    geometries,
    materials,
    colors,
    sync,
    cutouts: new CutoutMeshes(three, materials, {
      cameraYawDeg: usedCameraYawDeg,
      outlines: cutoutHulls,
    }),
    cutoutHulls,
    particles: new ParticleSystem(three, world, scene, materials, settings),
    lighting: new LightingRig(three, world, scene, colors, settings),
    cameraRig,
    sky,
    fog,
    postUniforms,
    frameStyle: new FrameStyle(postUniforms, sky, fog, options.shake),
    debugDraw: new DebugDrawLayer(three, debugScene, colors),
    captureTargets: new CaptureTargets(three),
    generated: new GeneratedContent({
      three,
      world,
      scene,
      materials: materials.generatedMaterials(),
      colors,
      palette: paletteFrameOf(world, styleUniforms),
      quality: settings,
      setCullDistance: (cull) => generatedStage.setCullDistance(cull),
      // M23 §6.2: Open World ring decor, kept around the drawn view (the editor's camera too).
      camera: drawnViewCamera(cameraRig.position, options.viewPosition),
    }),
  };
}

/**
 * The World Position generated content measures Open World ring decor from (M23 §6.2): the
 * `viewPosition` of the rig's (live) `rigPosition`, or the rig's own without one.
 */
export function drawnViewCamera(
  rigPosition: Readonly<Vec3>,
  viewPosition?: (rig: Readonly<Vec3>) => Readonly<Vec3>,
): () => Readonly<Vec3> {
  return viewPosition === undefined ? () => rigPosition : () => viewPosition(rigPosition);
}

/** The Frame's palette for generated colors, as one reused view (no object per call). */
export function paletteFrameOf(world: World, uniforms: StyleUniforms): () => RevisedPaletteFrame {
  const frame: RevisedPaletteFrame = {
    get style() {
      return world.resource("style");
    },
    get framePalette() {
      return uniforms.framePalette;
    },
    get revision() {
      return uniforms.revision;
    },
  };
  return () => frame;
}

/** Subscribes render sync, the cutouts and the light pool to the World. Call outside phases. */
export function startBackendParts(parts: BackendParts, world: World): void {
  parts.sync.start();
  parts.cutouts.attach(world, parts.scene);
  parts.lighting.start();
}

/** Disposes every part (GPU resources included) and removes the counters' wrappers. */
export function disposeBackendParts(parts: BackendParts): void {
  parts.sync.dispose();
  parts.cutouts.detach();
  parts.cutoutHulls.dispose();
  parts.particles.dispose();
  parts.lighting.dispose();
  parts.debugDraw.dispose();
  parts.materials.dispose();
  parts.geometries.dispose();
  parts.captureTargets.dispose();
  parts.generated.dispose();
  parts.counters.dispose();
}
