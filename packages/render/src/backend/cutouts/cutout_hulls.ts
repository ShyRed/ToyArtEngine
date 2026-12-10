/**
 * The colored hull outline of Paper Cutouts (REN-14, M03 contract §9.1, principles.md §5.2): the
 * {@link CutoutOutlines} hook of `CutoutMeshes`, drawn with the outline hull material of §7.1.
 *
 * - One hull child mesh per cutout whose `paperCutout.outlinePx` is above 0 (0 = none). The hull
 *   shares the card's geometry (it carries `outlineNormal`) and is its child, so it follows the
 *   card's placement and wobble.
 * - Width: `outlinePx` at 1080 p with a 1 px floor (`cutoutOutlineWidthPx`, applied by the hull
 *   graph); one width uniform per distinct `outlinePx`, set once.
 * - Color: the card's front color with L × 0.55 and its hue pulled halfway toward `palette.ink`,
 *   never below L 0.22 (`cutoutOutlineColor`); opacity `outline.opacity × w(outline.enabled)`.
 *   Cutouts are environment pieces, so the per-role `outline.targets` weights do not apply: the
 *   outline is the cutout's own data.
 * - Style writes only uniform values each Frame (allocation-free); hulls appear and disappear only
 *   with their card (spawn, despawn, a rebuild), never by style (U1).
 *
 * @module
 */

import { styleChannel } from "@toyart/style";
import { cutoutOutlineColor, type OklabColor } from "../../cutouts/cutout_params.ts";
import { type LinearColorTarget, linearColorToOklab, oklabToLinearColor } from "../color_math.ts";
import { defineHullMaterialFactory, type HullMaterialHandle } from "../outline/hull_material.ts";
import type { MultiMaterialMesh } from "../particles/three_extras.ts";
import type { StyleUniformsApi } from "../seams.ts";
import type { Material, Mesh, ThreeModule } from "../three_types.ts";
import { tagRenderPass } from "../passes/render_pass_tags.ts";
import type { CutoutOutlines } from "./cutout_meshes.ts";
import { setMaterialWireframe } from "../wireframe.ts";

/** The linear base color of a card's front material (its toy material's `baseColor` uniform). */
export type FrontColorOf = (front: Material) => Readonly<LinearColorTarget> | undefined;

interface CutoutHull {
  readonly hull: Mesh;
  readonly handle: HullMaterialHandle;
  readonly front: Material;
}

const OUTLINE_ENABLED = styleChannel("outline.enabled");
const OUTLINE_OPACITY = styleChannel("outline.opacity");
const INK = styleChannel("palette.ink");

/** Reused scratch (allocation-free style writes). */
const labScratch = new Float64Array(3);
const outlineScratch = new Float64Array(3);
class OklabScratch implements OklabColor {
  l = 0.5;
  a = 0.5;
  b = 0.5;
}
const frontLab = new OklabScratch();
const inkLab = new OklabScratch();
const outlineLab = new OklabScratch();

/** The cutout outlines of one backend (see the module doc). */
export class CutoutHulls implements CutoutOutlines {
  readonly #three: ThreeModule;
  readonly #frontColorOf: FrontColorOf;
  /** One hull material factory (and width uniform) per distinct `outlinePx`. */
  readonly #factories = new Map<number, () => HullMaterialHandle>();
  readonly #byMesh = new Map<MultiMaterialMesh, CutoutHull>();
  /** Dense list for the allocation-free style writes. */
  readonly #list: CutoutHull[] = [];
  /** The style uniforms revision the hulls were last written at (-1: never). */
  #appliedRevision = -1;
  /** A hull was attached since the last style write. */
  #unstyled = false;
  /** Debug wireframe on every cutout hull (DEV-20); new hulls inherit it. */
  #wireframe = false;

  constructor(three: ThreeModule, frontColorOf: FrontColorOf) {
    this.#three = three;
    this.#frontColorOf = frontColorOf;
  }

  /** Number of cutout hulls in the scene. */
  get count(): number {
    return this.#list.length;
  }

  /** The hull of a cutout mesh, if it has one (tests). */
  hullOf(mesh: MultiMaterialMesh): Mesh | undefined {
    return this.#byMesh.get(mesh)?.hull;
  }

  /** The hull material uniforms of a cutout mesh (tests). */
  hullMaterialOf(mesh: MultiMaterialMesh): HullMaterialHandle | undefined {
    return this.#byMesh.get(mesh)?.handle;
  }

  attach(mesh: MultiMaterialMesh, outlinePx: number): void {
    if (!(outlinePx > 0) || this.#byMesh.has(mesh)) return;
    const handle = this.#factoryFor(outlinePx)();
    handle.material.name = `cutoutHull:${outlinePx}`;
    if (this.#wireframe) setMaterialWireframe(handle.material, true);
    const hull = new this.#three.Mesh(mesh.geometry, handle.material);
    hull.name = `hull:${mesh.name}`;
    tagRenderPass(hull, "outline"); // M24 §4.2
    hull.castShadow = false;
    hull.receiveShadow = false;
    mesh.add(hull);
    const record: CutoutHull = { hull, handle, front: mesh.material[0] };
    this.#byMesh.set(mesh, record);
    this.#list.push(record);
    this.#unstyled = true;
  }

  detach(mesh: MultiMaterialMesh): void {
    const record = this.#byMesh.get(mesh);
    if (record === undefined) return;
    record.hull.removeFromParent();
    record.handle.material.dispose();
    this.#byMesh.delete(mesh);
    const index = this.#list.indexOf(record);
    const last = this.#list.pop();
    if (last !== undefined && last !== record) this.#list[index] = last;
  }

  /**
   * Each Frame: color and opacity of every cutout hull from the Frame's Style Vector; skipped while
   * the style uniforms' revision is unchanged and no hull is new. Allocation-free.
   */
  applyStyle(uniforms: StyleUniformsApi): void {
    if (uniforms.revision === this.#appliedRevision && !this.#unstyled) return;
    this.#appliedRevision = uniforms.revision;
    this.#unstyled = false;
    const vector = uniforms.frameVector;
    const enabled = Math.min(Math.max(vector[OUTLINE_ENABLED], 0), 1);
    const opacity = vector[OUTLINE_OPACITY] * enabled;
    inkLab.l = vector[INK];
    inkLab.a = vector[INK + 1];
    inkLab.b = vector[INK + 2];
    const list = this.#list;
    for (let index = 0; index < list.length; index++) {
      const record = list[index];
      const front = this.#frontColorOf(record.front);
      if (front !== undefined) {
        linearColorToOklab(front, labScratch);
        frontLab.l = labScratch[0];
        frontLab.a = labScratch[1];
        frontLab.b = labScratch[2];
        cutoutOutlineColor(frontLab, inkLab, outlineLab);
        outlineScratch[0] = outlineLab.l;
        outlineScratch[1] = outlineLab.a;
        outlineScratch[2] = outlineLab.b;
        oklabToLinearColor(outlineScratch, 0, record.handle.color.value);
      }
      record.handle.opacity.value = opacity;
    }
  }

  /** DEV-20: sets `wireframe` on every cutout hull material and on hulls attached later. */
  setWireframe(on: boolean): void {
    this.#wireframe = on;
    for (const record of this.#list) setMaterialWireframe(record.handle.material, on);
  }

  /** Removes every hull and disposes its material. */
  dispose(): void {
    for (const record of this.#list) {
      record.hull.removeFromParent();
      record.handle.material.dispose();
    }
    this.#list.length = 0;
    this.#byMesh.clear();
  }

  #factoryFor(outlinePx: number): () => HullMaterialHandle {
    let factory = this.#factories.get(outlinePx);
    if (factory === undefined) {
      factory = defineHullMaterialFactory(this.#three, this.#three.TSL.uniform(outlinePx));
      this.#factories.set(outlinePx, factory);
    }
    return factory;
  }
}
