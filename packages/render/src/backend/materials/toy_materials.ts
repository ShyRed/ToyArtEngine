/**
 * The toy material cache of one backend (M03 contract §6.5, invariant U7): materials keyed by
 * references (`materialKey`: family, colorRef, role class, Parallax Layer, rim scale, kind), never by
 * resolved values, so a palette change, blend or transition is a uniform write and never re-keys a
 * material. Reference counted; unused materials are kept for reuse and disposed once more than
 * {@link MAX_IDLE_MATERIALS} pile up.
 *
 * M04 adds the `solidTextured` kind (keyed by its `map` part; the map texture is passed to
 * {@link ToyMaterials.acquireEntry} when the material is created) and the `placeholder` kind, whose
 * accent color is the Palette Slot {@link PLACEHOLDER_ACCENT}.
 *
 * `applyStyle(uniforms, style)` writes every material's per-material uniforms from the Frame's
 * interpolated Style and Palette Vectors (allocation-free); `setMaterialClass` swaps every graph
 * (Quality switches only, U3).
 *
 * @module
 */

import { type MaterialFamilyId, styleChannel, type StyleState } from "@toyart/style";
import { detailFrequency, detailSeedOffset } from "../../materials/detail_params.ts";
import {
  FAMILY_PARAM_INDEX as F,
  familyChannelOffsets,
  familyDetailSeed,
} from "../../materials/family_params.ts";
import { materialKey, type MaterialKeyParts } from "../../materials/material_key.ts";
import { ColorResolver, type ColorSource } from "../color_resolver.ts";
import type { ParticleVertexStage, StyleUniformsApi, ToyMaterialsApi } from "../seams.ts";
import type { Material, Texture, ThreeModule } from "../three_types.ts";
import {
  defineToyMaterialFactory,
  type ToyMaterialFactory,
  type ToyMaterialHandle,
} from "./material_class.ts";
import {
  graphKeyOf,
  isGeneratedKind,
  type ToyGraphKind,
  type TuftVertexStage,
} from "./toy_material.ts";
import type { GeneratedVertexStage } from "../generated/generated_vertex.ts";
import { toyThree } from "./toy_three.ts";
import { pulsePhaseSlot } from "../tick_phases.ts";
import type { ToySharedUniforms } from "./toy_uniforms.ts";
import { setMaterialWireframe } from "../wireframe.ts";

/**
 * Unused materials kept for reuse before they are disposed (M01). Keys are references, so this
 * only bounds Entities that change their key (color, family or role) many times.
 */
export const MAX_IDLE_MATERIALS = 64;

/** The Palette Slot of the placeholder checker's second color (M04 §12.7). */
export const PLACEHOLDER_ACCENT = "hazard";

/** The tint of generated materials: white, so the vertex colors show unchanged (M11 §11.2). */
export const GENERATED_TINT = "#FFFFFF";

/** Where generated content gets its materials (M11 §11.2); `toyMaterials.generatedMaterials()`. */
export interface GeneratedMaterialSource {
  /** The family's generated material, instanced (sway, tint, fade) or not (sway). */
  acquire(family: MaterialFamilyId, instanced: boolean): Material;
  release(material: Material): void;
}

/** Shortest emissive pulse period (s) the closed-form phase divides by. */
const MIN_PULSE_PERIOD_S = 0.001;

/** A cached toy material. */
export interface ToyMaterialEntry {
  readonly key: string;
  readonly parts: MaterialKeyParts;
  readonly kind: ToyGraphKind;
  readonly handle: ToyMaterialHandle;
  readonly color: ColorSource;
  /** The accent color of a `placeholder` material (null for every other kind). */
  readonly accent: ColorSource | null;
  /** The base color map of a `solidTextured` material (null otherwise). */
  map: Texture | null;
  /** The family's constant detail seed offset. */
  readonly seedOffset: number;
  /** Meshes using it (acquire minus release). */
  references: number;
  /** Index in the dense entry list. */
  index: number;
  /** The family's slot in the integrated phases (`pulsePhaseSlot`). */
  readonly pulseSlot: number;
}

/** Options of {@link ToyMaterials}. */
export interface ToyMaterialsOptions {
  /** The Quality Preset's material class at creation. Default "full". */
  readonly materialClass?: "lite" | "full";
  /** Vertex stage of the particle kinds (stream D). Default: none (particles at their geometry). */
  readonly particleStage?: ParticleVertexStage | null;
  /** Vertex stage of the tuft graph (stream D's `createTuftVertexStage`). Default: none (static). */
  readonly tuftStage?: TuftVertexStage | null;
  /** Since M11: sway and fade of the generated kinds (`createGeneratedVertexStage`). Default: static. */
  readonly generatedStage?: GeneratedVertexStage | null;
  /** Shared palette-reference resolver (one TAE4002 warning per unknown slot). */
  readonly colors?: ColorResolver;
  /**
   * The Frame's integrated phases (`TickPhases.frame`): each material's emissive pulse phase.
   * Default: none (the closed form `tickTime / pulsePeriodS`, enough for constant periods).
   */
  readonly pulsePhases?: Readonly<Float64Array>;
}

const ENVIRONMENT_RIM_SCALE = styleChannel("rim.environmentScale");

/** Style Vector offsets of `parallax.l<n>.{tint,lightness,contrast}`. */
const PARALLAX_OFFSETS: readonly (readonly [number, number, number])[] = [0, 1, 2, 3, 4, 5].map(
  (layer) =>
    [
      styleChannel(`parallax.l${layer}.tint`),
      styleChannel(`parallax.l${layer}.lightness`),
      styleChannel(`parallax.l${layer}.contrast`),
    ] as const,
);

/** The toy materials of one backend (see the module doc). */
export class ToyMaterials implements ToyMaterialsApi {
  readonly #createMaterial: ToyMaterialFactory;
  readonly #colors: ColorResolver;
  readonly #byKey = new Map<string, ToyMaterialEntry>();
  readonly #byMaterial = new Map<Material, ToyMaterialEntry>();
  /** Dense list for allocation-free iteration. */
  readonly #list: ToyMaterialEntry[] = [];
  #materialClass: "lite" | "full";
  /** Debug wireframe on every material (DEV-20); new materials inherit it. */
  #wireframe = false;
  #idle = 0;
  #lastUniforms: StyleUniformsApi | null = null;
  #lastStyle: StyleState | null = null;
  /** The style uniforms revision every entry was last written at (-1: never). */
  #appliedRevision = -1;
  readonly #shared: ToySharedUniforms;
  readonly #pulsePhases: Readonly<Float64Array> | null;

  constructor(three: ThreeModule, shared: ToySharedUniforms, options: ToyMaterialsOptions = {}) {
    this.#materialClass = options.materialClass ?? "full";
    this.#colors = options.colors ?? new ColorResolver();
    this.#shared = shared;
    this.#pulsePhases = options.pulsePhases ?? null;
    this.#createMaterial = defineToyMaterialFactory(
      toyThree(three),
      shared,
      {
        particle: options.particleStage ?? null,
        tuft: options.tuftStage ?? null,
        generated: options.generatedStage ?? null,
      },
    );
  }

  /** The shared material for these key parts; `release` it when done. */
  acquire(parts: MaterialKeyParts): Material {
    return this.acquireEntry(parts, parts.kind).handle.material;
  }

  /** A felt tuft material: the `fuzz` solid graph with the tuft vertex stage (§9.4). */
  acquireTuft(parts: MaterialKeyParts): Material {
    return this.acquireEntry(parts, "tuft").handle.material;
  }

  /**
   * The tuft materials as stream D's `TuftMaterialSource` (`TuftMeshesOptions.tuftMaterial`): felt,
   * environment, by color reference.
   */
  tuftMaterials(): {
    acquire(colorRef: string): Material;
    release(material: Material): void;
  } {
    return {
      acquire: (colorRef) =>
        this.acquireTuft({
          family: "felt",
          colorRef,
          roleClass: "environment",
          parallaxLayer: -1,
          rimScale: 1,
          kind: "solid",
        }),
      release: (material) => this.release(material),
    };
  }

  /**
   * Since M11: the generated-content materials (§11.2): one `generated` (static batches) and one
   * `generatedInstanced` material per Material Family, environment role, white tint (the vertex
   * colors carry the Palette Slots).
   */
  generatedMaterials(): GeneratedMaterialSource {
    return {
      acquire: (family, instanced) =>
        this.acquireEntry(
          {
            family,
            colorRef: GENERATED_TINT,
            roleClass: "environment",
            parallaxLayer: -1,
            rimScale: 1,
            kind: "solid",
          },
          instanced ? "generatedInstanced" : "generated",
        ).handle.material,
      release: (material) => this.release(material),
    };
  }

  /**
   * Like {@link acquire}, returning the cache entry (hulls read its base color uniform). `map` is
   * the texture of a `solidTextured` material, used only when the entry is created (the key's
   * `map` part names it, so one key always means one texture).
   */
  acquireEntry(
    parts: MaterialKeyParts,
    kind: ToyGraphKind = parts.kind,
    map: Texture | null = null,
  ): ToyMaterialEntry {
    const key = kind === "tuft" || isGeneratedKind(kind)
      ? `${materialKey(parts)}|${kind}`
      : materialKey(parts);
    let entry = this.#byKey.get(key);
    if (entry === undefined) {
      const ownMap = kind === "solidTextured" ? map : null;
      const handle = this.#createMaterial(
        graphKeyOf(parts.family, kind, this.#materialClass),
        { map: ownMap },
      );
      handle.material.name = `toy:${key}`;
      if (this.#wireframe) setMaterialWireframe(handle.material, true);
      entry = {
        key,
        parts: { ...parts },
        kind,
        handle,
        color: this.#colors.source(parts.colorRef),
        accent: kind === "placeholder" ? this.#colors.source(PLACEHOLDER_ACCENT) : null,
        map: ownMap,
        seedOffset: detailSeedOffset(familyDetailSeed(parts.family)),
        references: 0,
        index: this.#list.length,
        pulseSlot: pulsePhaseSlot(parts.family),
      };
      this.#byKey.set(key, entry);
      this.#byMaterial.set(handle.material, entry);
      this.#list.push(entry);
      if (this.#lastUniforms !== null && this.#lastStyle !== null) {
        this.#write(entry, this.#lastUniforms, this.#lastStyle);
      }
    } else {
      if (kind === "solidTextured" && map !== null && entry.map !== map) {
        // The texture Asset was hot-reloaded: the key names the same Asset, the texture is new.
        entry.map = map;
        entry.handle.setMap(map);
      }
      if (entry.references === 0) this.#idle--;
    }
    entry.references++;
    return entry;
  }

  /** The cache entry of a material from this cache, if any. */
  entryOf(material: Material): ToyMaterialEntry | undefined {
    return this.#byMaterial.get(material);
  }

  /** Gives back a material from {@link acquire}. */
  release(material: Material): void {
    const entry = this.#byMaterial.get(material);
    if (entry === undefined || entry.references === 0) return;
    entry.references--;
    if (entry.references === 0) {
      this.#idle++;
      if (this.#idle > MAX_IDLE_MATERIALS) this.#disposeIdle();
    }
  }

  /**
   * Writes every material's per-material uniforms from the Frame's vectors; a no-op while the style
   * uniforms' revision is unchanged. Allocation-free.
   */
  applyStyle(uniforms: StyleUniformsApi, style: StyleState): void {
    // Unchanged Frame vectors: every entry already holds them (new entries are written on acquire).
    if (
      uniforms === this.#lastUniforms && style === this.#lastStyle &&
      uniforms.revision === this.#appliedRevision
    ) return;
    this.#lastUniforms = uniforms;
    this.#lastStyle = style;
    this.#appliedRevision = uniforms.revision;
    const list = this.#list;
    for (let index = 0; index < list.length; index++) this.#write(list[index], uniforms, style);
  }

  /**
   * Every Frame: each material's emissive pulse phase. Cheap, so it also runs on Frames whose
   * style did not change (the phase moves with Tick time). Allocation-free.
   */
  applyPulsePhases(): void {
    const uniforms = this.#lastUniforms;
    if (uniforms === null) return;
    const list = this.#list;
    for (let index = 0; index < list.length; index++) this.#writePhase(list[index], uniforms);
  }

  #writePhase(entry: ToyMaterialEntry, uniforms: StyleUniformsApi): void {
    const phases = this.#pulsePhases;
    if (phases !== null) {
      entry.handle.uniforms.emissivePulsePhase.value = phases[entry.pulseSlot];
      return;
    }
    const period =
      uniforms.frameVector[familyChannelOffsets(entry.parts.family)[F.emissivePulsePeriodS]];
    entry.handle.uniforms.emissivePulsePhase.value = this.#shared.tickTime.value /
      Math.max(period, MIN_PULSE_PERIOD_S);
  }

  /** Swaps every material's graph to the class of a new Quality Preset (Quality switches only). */
  setMaterialClass(materialClass: "lite" | "full"): void {
    if (materialClass === this.#materialClass) return;
    this.#materialClass = materialClass;
    for (const entry of this.#list) entry.handle.setMaterialClass(materialClass);
  }

  /** DEV-20: sets `wireframe` on every cached material and on materials created later. */
  setWireframe(on: boolean): void {
    this.#wireframe = on;
    for (const entry of this.#list) setMaterialWireframe(entry.handle.material, on);
  }

  /** True while the debug wireframe is on. */
  get wireframe(): boolean {
    return this.#wireframe;
  }

  /** The current material class. */
  get materialClass(): "lite" | "full" {
    return this.#materialClass;
  }

  /** Number of cached materials, used or idle. */
  get size(): number {
    return this.#list.length;
  }

  /** Every cached entry (tests, the write audit). Allocates. */
  entries(): readonly ToyMaterialEntry[] {
    return [...this.#list];
  }

  /** Disposes every material. */
  dispose(): void {
    for (const entry of this.#list) entry.handle.material.dispose();
    this.#byKey.clear();
    this.#byMaterial.clear();
    this.#list.length = 0;
    this.#idle = 0;
  }

  #disposeIdle(): void {
    for (const entry of [...this.#list]) {
      if (entry.references > 0) continue;
      entry.handle.material.dispose();
      this.#byKey.delete(entry.key);
      this.#byMaterial.delete(entry.handle.material);
      const last = this.#list.pop();
      if (last !== undefined && last !== entry) {
        this.#list[entry.index] = last;
        last.index = entry.index;
      }
    }
    this.#idle = 0;
  }

  #write(entry: ToyMaterialEntry, uniforms: StyleUniformsApi, style: StyleState): void {
    const u = entry.handle.uniforms;
    const parts = entry.parts;
    const vector = uniforms.frameVector;
    // The family's channels, read straight from the vector (no intermediate object: U11).
    const o = familyChannelOffsets(parts.family);
    u.roughness.value = vector[o[F.roughness]];
    u.metalness.value = vector[o[F.metalness]];
    u.wrap.value = vector[o[F.wrap]];
    u.sheenAmount.value = vector[o[F.sheenAmount]];
    u.sheenRoughness.value = vector[o[F.sheenRoughness]];
    u.sheenLighten.value = vector[o[F.sheenLighten]];
    u.clearcoatAmount.value = vector[o[F.clearcoatAmount]];
    u.clearcoatRoughness.value = vector[o[F.clearcoatRoughness]];
    u.specularWeight.value = vector[o[F.specularWeight]];
    u.glazePooling.value = vector[o[F.glazePooling]];
    u.detailFrequency.value = detailFrequency(vector[o[F.detailScale]]);
    u.detailStrength.value = vector[o[F.detailStrength]];
    u.detailSeed.value = entry.seedOffset;
    u.emissiveIntensity.value = vector[o[F.emissiveIntensity]];
    u.emissivePulseAmount.value = vector[o[F.emissivePulseAmount]];
    this.#writePhase(entry, uniforms);
    u.rimScale.value = parts.rimScale *
      (parts.roleClass === "environment" ? vector[ENVIRONMENT_RIM_SCALE] : 1);
    const layer = parts.parallaxLayer;
    if (layer >= 0 && layer < PARALLAX_OFFSETS.length) {
      const offsets = PARALLAX_OFFSETS[layer];
      u.parallaxTint.value = vector[offsets[0]];
      u.parallaxLightness.value = vector[offsets[1]];
      u.parallaxContrast.value = vector[offsets[2]];
    } else {
      u.parallaxTint.value = 0;
      u.parallaxLightness.value = 0;
      u.parallaxContrast.value = 1;
    }
    this.#colors.writeLinear(entry.color, style, uniforms.framePalette, u.baseColor.value);
    if (entry.accent !== null) {
      this.#colors.writeLinear(entry.accent, style, uniforms.framePalette, u.accentColor.value);
    }
  }
}
