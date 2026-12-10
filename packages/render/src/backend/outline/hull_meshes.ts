/**
 * Outline hulls (REN-09, M03 contract §7.1; `HullsApi` of §17.2): one hull child mesh per drawn
 * Entity with a gameplay role in the Quality Preset's hull roles (or `styleOverride.outline:
 * "always"`; `"never"` gets none). A hull shares its object's geometry and is its child, so it
 * inherits the transform, `mesh.offset` and `feelPose` (squash deforms the outline too).
 *
 * Hulls are created and removed only by render sync (spawn, despawn, a `readability`,
 * `styleOverride` or material change: a new render object) and by {@link Hulls.setRoles} (a Quality
 * switch). A glTF model (M04 §12.5) registers one target per primitive; the hull of a skinned
 * primitive is a `SkinnedMesh` bound to its skeleton (`skinned_hulls.ts`) with the skinned
 * variant of the hull material. Style only writes uniforms: hull color from the toy material's base color, opacity from
 * the role and the `outline.*` weights, width from `outline.widthPx`; it never touches `visible`.
 *
 * Since M18 (§13.5, A11Y-08): hulls of gameplay roles (every role but `environment`) multiply
 * their width by `renderer.accessibility.outlineScale` (1..3) and never fall below its
 * `outlineOpacityFloor` (0..1); both are uniform writes (high contrast: 2 and 1). Far outlines
 * (`outline/far_outlines.ts`) hide the hulls of distant skinned Entities through `visible`.
 *
 * @module
 */

import { styleChannel } from "@toyart/style";
import type { ReadabilityRole } from "../../components/readability.ts";
import type { RenderAccessibility } from "../../accessibility.ts";
import {
  clampOutlineAccessibility,
  isGameplayOutlineRole,
  OUTLINE_TARGET_OF_ROLE,
  outlineColorOklab,
  outlineOpacity,
  type OutlineTargetName,
} from "../../outline/outline_params.ts";
import { linearColorToOklab, oklabToLinearColor } from "../color_math.ts";
import type { ToyMaterialEntry } from "../materials/toy_materials.ts";
import type { HullsApi, StyleUniformsApi } from "../seams.ts";
import type { BufferGeometry, Mesh, ThreeModule, TslUniform } from "../three_types.ts";
import { isSkinnedMesh, type SkinnedMesh } from "../three_types_skinning.ts";
import {
  defineHullMaterialFactory,
  type HullMaterialFactory,
  type HullMaterialHandle,
} from "./hull_material.ts";
import { createSkinnedHull, skinnedHullGeometry } from "./skinned_hulls.ts";
import { tagRenderPass } from "../passes/render_pass_tags.ts";
import { setMaterialWireframe } from "../wireframe.ts";

/** What hulls need to know about a drawn Entity (render sync's slot satisfies it). */
export interface HullTarget {
  /** Unique per target: the EntityId of a mesh slot, a negative id per glTF model primitive. */
  readonly id: number;
  readonly object: Mesh;
  /** `readability.role` ("environment" without the Component). */
  readonly role: ReadabilityRole;
  /** `styleOverride.outline` ("auto" without the Component). */
  readonly outline: "auto" | "always" | "never";
  /** The toy material the object currently draws with. */
  readonly materialEntry: ToyMaterialEntry | undefined;
}

interface HullMaterialRecord {
  readonly key: string;
  readonly handle: HullMaterialHandle;
  readonly toy: ToyMaterialEntry;
  readonly role: ReadabilityRole;
  readonly always: boolean;
  readonly skinned: boolean;
  references: number;
}

interface HullRecord {
  readonly mesh: Mesh;
  material: HullMaterialRecord;
}

const OUTLINE = {
  enabled: styleChannel("outline.enabled"),
  widthPx: styleChannel("outline.widthPx"),
  opacity: styleChannel("outline.opacity"),
  playerOpacity: styleChannel("outline.playerOpacity"),
  darken: styleChannel("outline.darken"),
  chroma: styleChannel("outline.chroma"),
  hueDeg: styleChannel("outline.hueDeg"),
  huePull: styleChannel("outline.huePull"),
};
const TARGET_WEIGHT: Readonly<Record<OutlineTargetName, number>> = {
  characters: styleChannel("outline.targets=characters"),
  interactive: styleChannel("outline.targets=interactive"),
  collectibles: styleChannel("outline.targets=collectibles"),
  hazards: styleChannel("outline.targets=hazards"),
  environment: styleChannel("outline.targets=environment"),
};

/** Reused scratch (allocation-free style writes). */
const labScratch = new Float64Array(3);
const outlineScratch = new Float64Array(3);
/** Class instances (not object literals): their maps share no transition tree with schema objects,
 *  so V8 keeps every field an unboxed double and the style writes allocate nothing (U11). */
class ColorScratch {
  darken = 0.5;
  chroma = 0.5;
  hueDeg = 0.5;
  huePull = 0.5;
}
class OpacityScratch {
  enabled = 0.5;
  targetWeight = 0.5;
  opacity = 0.5;
  playerOpacity = 0.5;
}
const colorParams = new ColorScratch();
const opacityParams = new OpacityScratch();
/** The clamped accessibility knobs of this Frame: [outlineScale, outlineOpacityFloor]. */
const accessibilityScratch = new Float64Array(2);

/** The outline hulls of one backend (see the module doc). */
export class Hulls implements HullsApi {
  /** `outline.widthPx` (at 1080 p), shared by every hull material. */
  readonly widthPx: TslUniform<number>;
  readonly #three: ThreeModule;
  readonly #createMaterial: HullMaterialFactory;
  readonly #roles = new Set<ReadabilityRole>();
  readonly #targets = new Map<number, HullTarget>();
  readonly #hulls = new Map<number, HullRecord>();
  readonly #materials = new Map<string, HullMaterialRecord>();
  /** Dense list of live hull materials for allocation-free style writes. */
  readonly #materialList: HullMaterialRecord[] = [];
  /** The style uniforms revision the hull materials were last written at (-1: never). */
  #appliedRevision = -1;
  /** A hull material was created since the last style write. */
  #unstyled = false;
  /** Debug wireframe on every hull material (DEV-20); new materials inherit it. */
  #wireframe = false;
  /** `renderer.accessibility` (M18 §13.5), read every Frame; null = the defaults. */
  #accessibility: RenderAccessibility | null = null;
  /** The clamped [outlineScale, outlineOpacityFloor] last written to the hull materials. */
  readonly #appliedAccessibility = Float64Array.of(1, 0);

  constructor(three: ThreeModule, roles: readonly ReadabilityRole[]) {
    this.#three = three;
    this.widthPx = three.TSL.uniform(1.25);
    this.#createMaterial = defineHullMaterialFactory(three, this.widthPx);
    for (const role of roles) this.#roles.add(role);
  }

  /** Number of hull meshes in the scene (tests, renderInfo). */
  get count(): number {
    return this.#hulls.size;
  }

  /** The hull mesh of a target, if it has one. */
  hullOf(target: HullTarget): Mesh | undefined {
    return this.#hulls.get(target.id)?.mesh;
  }

  /** The hull material uniforms of a target (tests). */
  hullMaterialOf(target: HullTarget): HullMaterialHandle | undefined {
    return this.#hulls.get(target.id)?.material.handle;
  }

  /**
   * Render sync: a target was added, or its role, outline policy, material or geometry changed.
   * Adds, removes or rebinds its hull so it matches.
   */
  update(target: HullTarget): void {
    this.#targets.set(target.id, target);
    const record = this.#hulls.get(target.id);
    const entry = target.materialEntry;
    if (!this.#wantsHull(target) || entry === undefined) {
      if (record !== undefined) this.#removeHull(target.id, record);
      return;
    }
    const always = target.outline === "always";
    const skinned = isSkinnedMesh(target.object);
    const key = `${entry.key}|${target.role}|${always ? "always" : "auto"}${
      skinned ? "|skinned" : ""
    }`;
    if (record === undefined) {
      const material = this.#acquire(key, entry, target.role, always, skinned);
      const mesh = skinned
        ? createSkinnedHull(this.#three, target.object as SkinnedMesh, material.handle.material)
        : new this.#three.Mesh(target.object.geometry, material.handle.material);
      mesh.name = `hull:${target.id}`;
      tagRenderPass(mesh, "outline"); // M24 §4.2
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      target.object.add(mesh);
      this.#hulls.set(target.id, { mesh, material });
      return;
    }
    const geometry = this.#hullGeometryOf(target);
    if (record.mesh.geometry !== geometry) record.mesh.geometry = geometry;
    if (record.material.key !== key) {
      const next = this.#acquire(key, entry, target.role, always, skinned);
      this.#release(record.material);
      record.material = next;
      record.mesh.material = next.handle.material;
    }
  }

  /** Render sync: a target was removed. */
  remove(target: HullTarget): void {
    this.#targets.delete(target.id);
    const record = this.#hulls.get(target.id);
    if (record !== undefined) this.#removeHull(target.id, record);
  }

  /** Quality switch only: add or remove hull meshes so exactly these roles have hulls. */
  setRoles(roles: readonly ReadabilityRole[]): void {
    this.#roles.clear();
    for (const role of roles) this.#roles.add(role);
    for (const target of this.#targets.values()) this.update(target);
  }

  /**
   * Each Frame: hull width, colors and opacities from the Frame's Style Vector; skipped while the
   * style uniforms' revision is unchanged and no hull material is new. Allocation-free.
   */
  applyStyle(uniforms: StyleUniformsApi): void {
    const knobsChanged = this.#readAccessibility();
    if (uniforms.revision === this.#appliedRevision && !this.#unstyled && !knobsChanged) return;
    this.#appliedRevision = uniforms.revision;
    this.#unstyled = false;
    const vector = uniforms.frameVector;
    this.widthPx.value = vector[OUTLINE.widthPx];
    colorParams.darken = vector[OUTLINE.darken];
    colorParams.chroma = vector[OUTLINE.chroma];
    colorParams.hueDeg = vector[OUTLINE.hueDeg];
    colorParams.huePull = vector[OUTLINE.huePull];
    opacityParams.enabled = vector[OUTLINE.enabled];
    opacityParams.opacity = vector[OUTLINE.opacity];
    opacityParams.playerOpacity = vector[OUTLINE.playerOpacity];
    const list = this.#materialList;
    for (let index = 0; index < list.length; index++) {
      const record = list[index];
      linearColorToOklab(record.toy.handle.uniforms.baseColor.value, labScratch);
      outlineColorOklab(labScratch, colorParams, outlineScratch);
      oklabToLinearColor(outlineScratch, 0, record.handle.color.value);
      opacityParams.targetWeight = vector[TARGET_WEIGHT[OUTLINE_TARGET_OF_ROLE[record.role]]];
      const opacity = outlineOpacity(record.role, opacityParams, record.always);
      if (isGameplayOutlineRole(record.role)) {
        const floor = this.#appliedAccessibility[1];
        record.handle.opacity.value = opacity < floor ? floor : opacity;
        record.handle.widthScale.value = this.#appliedAccessibility[0];
      } else {
        record.handle.opacity.value = opacity;
        record.handle.widthScale.value = 1;
      }
    }
  }

  /**
   * Since M18 (§13.5): the `renderer.accessibility` object whose `outlineScale` and
   * `outlineOpacityFloor` gameplay-role hulls follow (read every Frame by {@link applyStyle}).
   */
  setAccessibility(accessibility: RenderAccessibility): void {
    this.#accessibility = accessibility;
  }

  /** Reads and clamps the accessibility knobs; true when they changed since the last write. */
  #readAccessibility(): boolean {
    const source = this.#accessibility;
    if (source === null) return false;
    clampOutlineAccessibility(source, accessibilityScratch);
    const applied = this.#appliedAccessibility;
    if (applied[0] === accessibilityScratch[0] && applied[1] === accessibilityScratch[1]) {
      return false;
    }
    applied[0] = accessibilityScratch[0];
    applied[1] = accessibilityScratch[1];
    return true;
  }

  /** DEV-20: sets `wireframe` on every hull material and on materials created later. */
  setWireframe(on: boolean): void {
    this.#wireframe = on;
    for (const record of this.#materialList) setMaterialWireframe(record.handle.material, on);
  }

  /** Removes every hull and disposes every hull material. */
  dispose(): void {
    for (const [id, record] of this.#hulls) this.#removeHull(id, record);
    for (const record of this.#materialList) record.handle.material.dispose();
    this.#materials.clear();
    this.#materialList.length = 0;
    this.#targets.clear();
  }

  /** The geometry a target's hull draws: shared, or the skinned hull geometry. */
  #hullGeometryOf(target: HullTarget): BufferGeometry {
    const object = target.object;
    return isSkinnedMesh(object)
      ? skinnedHullGeometry(this.#three, object.geometry)
      : object.geometry;
  }

  #wantsHull(target: HullTarget): boolean {
    if (target.outline === "never") return false;
    if (target.outline === "always") return true;
    return target.role !== "environment" && this.#roles.has(target.role);
  }

  #removeHull(id: number, record: HullRecord): void {
    record.mesh.removeFromParent();
    this.#hulls.delete(id);
    this.#release(record.material);
  }

  #acquire(
    key: string,
    toy: ToyMaterialEntry,
    role: ReadabilityRole,
    always: boolean,
    skinned: boolean,
  ): HullMaterialRecord {
    let record = this.#materials.get(key);
    if (record === undefined) {
      const handle = this.#createMaterial(skinned);
      handle.material.name = `hull:${key}`;
      if (this.#wireframe) setMaterialWireframe(handle.material, true);
      record = { key, handle, toy, role, always, skinned, references: 0 };
      this.#materials.set(key, record);
      this.#materialList.push(record);
      this.#unstyled = true;
    }
    record.references++;
    return record;
  }

  #release(record: HullMaterialRecord): void {
    record.references--;
    if (record.references > 0) return;
    record.handle.material.dispose();
    this.#materials.delete(record.key);
    const index = this.#materialList.indexOf(record);
    if (index >= 0) this.#materialList.splice(index, 1);
  }
}
