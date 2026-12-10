/**
 * `renderer.thumbnail` on one browser backend (M08 contract §14.3; the steps are in
 * `thumbnails/thumbnail.ts`). Recipes and Toy Figures (M22 §10) are generated through the
 * Generation Pool (`thumbnail_generation.ts`) into a thumbnail-only generated mesh cache. One thumbnail renders at a time (later calls queue). During its
 * capture the thumbnail is **solo**: its group is in the scene at the game camera's aim point,
 * every other scene child except lights is hidden, and the camera looks at the group from the
 * three-quarter thumbnail view; the capture's end restores visibility and the next Frame places
 * the game camera (or the View Override) again.
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import { type Vec3, type World } from "@toyart/core";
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
    const run = () => this.#render(target, size);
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
    const assets = this.#assets();
    if (assets === null) {
      throw renderErrors.captureFailed({
        stage: "render",
        reason: "thumbnails need the Asset registry",
      });
    }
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
    const built = await buildThumbnail(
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
    try {
      const aim = this.#parts.cameraRig.aim;
      const origin = this.#origin();
      this.#solo = {
        group: built.group,
        relative: { x: aim.x - origin.x, y: aim.y - origin.y, z: aim.z - origin.z },
        view: thumbnailView({
          x: aim.x + built.center.x,
          y: aim.y + built.center.y,
          z: aim.z + built.center.z,
        }, built.radius),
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

  #assets(): AssetRegistry | null {
    const has = this.#world.registry.resources().some((resource) => resource.name === "assets");
    return has ? this.#world.resource("assets") : null;
  }
}
