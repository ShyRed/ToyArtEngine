/**
 * `renderer.thumbnail` on one browser backend (M08 contract §14.3; the steps are in
 * `thumbnails/thumbnail.ts`). Recipes and Toy Figures (M22 §10) are generated through the
 * Generation Pool (`thumbnail_generation.ts`) into a thumbnail-only generated mesh cache. One thumbnail renders at a time (later calls queue). During its
 * capture the thumbnail is **solo**: its group is in the scene at the game camera's aim point,
 * every other scene child except lights is hidden, and the camera looks at the group from the
 * three-quarter thumbnail view; the capture's end restores visibility and the next Frame places
 * the game camera (or the View Override) again.
 *
 * Portraits (M22 §15.2) go the same way: the Entity's generated Toy Figure (Resource
 * `toyFigureModels`) is drawn in its rest pose and the camera frames its head
 * (`thumbnails/portrait_view.ts`).
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import type { EntityId, Vec3, World } from "@toyart/core";
import { applyPerspectiveView } from "../editor_view/view_override.ts";
import type { CapturedPixels, CaptureOptions, ThumbnailTarget, ViewOverride } from "../renderer.ts";
import { renderErrors } from "../render_errors.ts";
import {
  buildThumbnail,
  pngDataUrl,
  THUMBNAIL_SIZE_PX,
  thumbnailView,
} from "../thumbnails/thumbnail.ts";
import { thumbnailParts, type ThumbnailPrefabDocument } from "../thumbnails/thumbnail_parts.ts";
import { figurePortraitView } from "../thumbnails/portrait_view.ts";
import {
  TOY_FIGURE_MODELS_RESOURCE,
  type ToyFigureModel,
  type ToyFigureModelSource,
} from "../figures/toy_figure_models.ts";
import {
  type GeneratedThumbnailPart,
  generatedThumbnailParts,
  isGeneratedTarget,
} from "../thumbnails/thumbnail_generated.ts";
import { type BackendParts, paletteFrameOf } from "./backend_parts.ts";
import { GeneratedMeshCache } from "./generated/generated_mesh_cache.ts";
import { poolThumbnailGeneration } from "./thumbnail_generation.ts";
import type { Object3D, ThreeModule } from "./three_types.ts";

/** The thumbnail being captured. */
interface Solo {
  readonly group: Object3D;
  /** Group position relative to the Floating Origin (the rig's aim point). */
  readonly relative: Vec3;
  readonly view: ViewOverride;
  /** Scene children hidden for the capture, with their previous visibility. */
  readonly hidden: Map<Object3D, boolean>;
}

/** Thumbnails of one backend (see the module doc). */
export class ThumbnailRenderer {
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #parts: BackendParts;
  readonly #capture: (options: CaptureOptions) => Promise<CapturedPixels>;
  #queue: Promise<unknown> = Promise.resolve();
  #solo: Solo | null = null;
  /** Generated meshes of Recipe and Toy Figure thumbnails (created on first use). */
  #generatedMeshes: GeneratedMeshCache | null = null;

  constructor(
    three: ThreeModule,
    world: World,
    parts: BackendParts,
    capture: (options: CaptureOptions) => Promise<CapturedPixels>,
  ) {
    this.#three = three;
    this.#world = world;
    this.#parts = parts;
    this.#capture = capture;
  }

  /** True while a thumbnail capture is being prepared or runs. */
  get active(): boolean {
    return this.#solo !== null;
  }

  /** A PNG data URL of `target` (queued behind the running thumbnail). */
  thumbnail(target: ThumbnailTarget, size: number = THUMBNAIL_SIZE_PX): Promise<string> {
    return this.#enqueue(() => this.#render(target, size));
  }

  /**
   * A PNG data URL of the head and shoulders of `entity`'s generated Toy Figure (M22 §15.2),
   * `size` × `size` px; queued like thumbnails. Fails with TAE2005 while the figure is not
   * generated yet.
   */
  portrait(entity: EntityId, size: number): Promise<string> {
    return this.#enqueue(() => this.#renderPortrait(entity, size));
  }

  #enqueue(run: () => Promise<string>): Promise<string> {
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  /** Puts the group into the scene and hides every other scene child except lights. */
  applySolo(): void {
    const solo = this.#solo;
    if (solo === null) return;
    const scene = this.#parts.scene;
    if ((solo.group as { readonly parent?: unknown }).parent !== scene) {
      solo.group.position.x = solo.relative.x;
      solo.group.position.y = solo.relative.y;
      solo.group.position.z = solo.relative.z;
      scene.add(solo.group);
      solo.group.updateMatrixWorld(true);
    }
    for (const child of scene.children) {
      if (child === solo.group || (child as { readonly isLight?: boolean }).isLight === true) {
        continue;
      }
      if (!solo.hidden.has(child)) solo.hidden.set(child, child.visible);
      child.visible = false;
    }
  }

  /** Points the game camera at the group (inside the capture's Frame preparation). */
  placeSoloCamera(): void {
    const solo = this.#solo;
    if (solo === null) return;
    const camera = this.#parts.cameraRig.camera;
    applyPerspectiveView(camera, solo.view, camera.aspect, this.#origin());
  }

  /** Restores the hidden scene children and takes the group out. */
  restoreSolo(): void {
    const solo = this.#solo;
    if (solo === null) return;
    for (const [child, visible] of solo.hidden) child.visible = visible;
    solo.hidden.clear();
    solo.group.removeFromParent();
  }

  async #render(target: ThumbnailTarget, size: number): Promise<string> {
    const assets = this.#requireAssets();
    let generated: GeneratedThumbnailPart[] = [];
    if (isGeneratedTarget(target)) {
      const generation = poolThumbnailGeneration(this.#world);
      if (generation === null) {
        throw renderErrors.captureFailed({
          stage: "render",
          reason: "Recipe and Toy Figure thumbnails need the procgen Plugin",
        });
      }
      generated = await generatedThumbnailParts(target, generation);
    }
    const parts = isGeneratedTarget(target) ? [] : await thumbnailParts(
      target,
      (id) => assets.document(id) as unknown as Promise<ThumbnailPrefabDocument>,
    );
    const built = await this.#build(assets, parts, generated);
    return await this.#captureSolo(built, size, (aim) =>
      thumbnailView({
        x: aim.x + built.center.x,
        y: aim.y + built.center.y,
        z: aim.z + built.center.z,
      }, built.radius));
  }

  async #renderPortrait(entity: EntityId, size: number): Promise<string> {
    const assets = this.#requireAssets();
    const model = this.#figureModel(entity);
    if (model === undefined) {
      throw renderErrors.captureFailed({
        stage: "render",
        reason: `Entity ${entity} has no generated Toy Figure yet`,
      });
    }
    const built = await this.#build(assets, [], [{
      // Figure versions are unique per World, so a regenerated figure never reuses a mesh.
      meshKey: `toyFigurePortrait:${model.version}`,
      mesh: model.figure.mesh,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: { x: 1, y: 1, z: 1 },
    }]);
    return await this.#captureSolo(
      built,
      size,
      (aim) => figurePortraitView(aim, model.figure.faceQuad),
    );
  }

  #build(
    assets: AssetRegistry,
    parts: Awaited<ReturnType<typeof thumbnailParts>>,
    generated: GeneratedThumbnailPart[],
  ): ReturnType<typeof buildThumbnail> {
    return buildThumbnail(
      {
        three: this.#three,
        geometries: this.#parts.geometries,
        materials: this.#parts.materials,
        hulls: this.#parts.sync.hulls,
        assets,
        generated: {
          meshes: this.#generatedMeshCache(),
          materials: this.#parts.materials.generatedMaterials(),
        },
      },
      parts,
      generated,
    );
  }

  /** Captures `built` alone, the camera at `viewAt(aim)`; releases it afterwards. */
  async #captureSolo(
    built: Awaited<ReturnType<typeof buildThumbnail>>,
    size: number,
    viewAt: (aim: Readonly<Vec3>) => ViewOverride,
  ): Promise<string> {
    try {
      const aim = this.#parts.cameraRig.aim;
      const origin = this.#origin();
      this.#solo = {
        group: built.group,
        relative: { x: aim.x - origin.x, y: aim.y - origin.y, z: aim.z - origin.z },
        view: viewAt(aim),
        hidden: new Map(),
      };
      const pixels = await this.#capture({
        width: size,
        height: size,
        deterministic: true,
        editor: false,
      });
      return await pngDataUrl(pixels);
    } finally {
      this.restoreSolo();
      this.#solo = null;
      built.release();
    }
  }

  #generatedMeshCache(): GeneratedMeshCache {
    this.#generatedMeshes ??= new GeneratedMeshCache(
      this.#three,
      this.#parts.colors,
      paletteFrameOf(this.#world, this.#parts.styleUniforms),
    );
    return this.#generatedMeshes;
  }

  #origin(): Readonly<Vec3> {
    return this.#world.resource("floatingOrigin").position;
  }

  #requireAssets(): AssetRegistry {
    const has = this.#world.registry.resources().some((resource) => resource.name === "assets");
    if (!has) {
      throw renderErrors.captureFailed({
        stage: "render",
        reason: "thumbnails need the Asset registry",
      });
    }
    return this.#world.resource("assets");
  }

  #figureModel(entity: EntityId): ToyFigureModel | undefined {
    const has = this.#world.registry.resources().some((resource) =>
      resource.name === TOY_FIGURE_MODELS_RESOURCE
    );
    if (!has) return undefined;
    return (this.#world.resource(TOY_FIGURE_MODELS_RESOURCE) as ToyFigureModelSource).model(entity);
  }
}
