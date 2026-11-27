/**
 * The toon TSL node material and its shared uniform group (§7.5).
 *
 * One material per `(family, hex)`, built on `MeshStandardNodeMaterial` with a custom lighting
 * model (a TSL `LightingModel` subclass, principles.md §5). Every toon material shares one uniform
 * group filled from `toonParamsFromStyle(style)`; per material there is only the base color and the
 * family's wrap. The band layout is fixed (4 thresholds, 5 values), so a new preset or band count
 * never recompiles shaders.
 *
 * Per light (`direct`):
 *   wrapped = saturate((N·L + wrap) / (1 + wrap))          wrap = family wrap, else shading.wrap
 *   diffuse = mix(wrapped, bandRamp(wrapped), toonMix)
 *   specular blob = smoothstep(threshold ± softness, N·H) · intensity, on the lit side only
 * After all lights (`finish`, principles.md §3.4 and §7):
 *   s      = 1 - keyShadow · keyWrapped                       how much the key light misses this pixel
 *   color  = diffuse · mix(1, normalizedShadowTint, shadowStrength · s)
 *   color  = max(color, litReference · minBrightness)          shadows never drop below the floor
 *   color += specular + rimColor · pow(1 - N·V, power) · intensity · smoothstep(-0.2, 0.4, keyN·L)
 * The base color gets the vertical OKLab lightness gradient (top/bottom offsets, principles.md §6)
 * from the object-local height (every cached geometry fits the unit box).
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import type { MaterialFamilyId, StylePreset } from "@toyart/style";
import { toonParamsFromStyle } from "../materials/toon_params.ts";
import type {
  Color,
  DirectLightData,
  LightingBuilder,
  LightingModel,
  Material,
  MeshStandardNodeMaterial,
  ThreeModule,
  TslNode,
  TslUniform,
  TslUniformGroup,
} from "./three_types.ts";

/** `userData` flag that marks the key light for the lighting model. */
export const KEY_LIGHT_FLAG = "toyartKeyLight";

/** The shared toon uniforms (one set per backend). */
interface ToonUniforms {
  readonly group: TslUniformGroup;
  readonly toonMix: TslUniform<number>;
  readonly wrap: TslUniform<number>;
  readonly bandThresholds: readonly TslUniform<number>[];
  readonly bandValues: readonly TslUniform<number>[];
  readonly bandSoftness: TslUniform<number>;
  readonly specularThreshold: TslUniform<number>;
  readonly specularSoftness: TslUniform<number>;
  readonly specularIntensity: TslUniform<number>;
  /** Linear shadow tint divided by its brightest channel (hue and chroma only). */
  readonly shadowTint: TslUniform<Color>;
  readonly shadowStrength: TslUniform<number>;
  readonly minBrightness: TslUniform<number>;
  readonly rimPower: TslUniform<number>;
  readonly rimIntensity: TslUniform<number>;
  readonly rimColor: TslUniform<Color>;
  readonly gradientTop: TslUniform<number>;
  readonly gradientBottom: TslUniform<number>;
}

/** A cached toon material and its per-material uniforms. */
interface ToonMaterialEntry {
  readonly key: string;
  readonly family: MaterialFamilyId;
  readonly material: MeshStandardNodeMaterial;
  readonly wrap: TslUniform<number>;
  /** Meshes using it (acquire minus release). */
  references: number;
}

/**
 * Unused materials kept for reuse before they are disposed. A palette change (style override, preset
 * switch) resolves every slot to new hex values, so without a cap each change would leave a full set
 * of node materials behind.
 */
const MAX_IDLE_MATERIALS = 64;

/**
 * The toon materials of one backend, keyed `family|hex` and reference counted: `release` every
 * material `acquire` returned. Unused ones are disposed once more than {@link MAX_IDLE_MATERIALS}
 * pile up.
 */
export class ToonMaterials {
  readonly #three: ThreeModule;
  readonly #uniforms: ToonUniforms;
  readonly #materials = new Map<string, ToonMaterialEntry>();
  readonly #byMaterial = new Map<Material, ToonMaterialEntry>();
  #idle = 0;
  readonly #createMaterial: (wrap: TslUniform<number>) => MeshStandardNodeMaterial;
  #style: Readonly<StylePreset> | null = null;

  constructor(three: ThreeModule) {
    this.#three = three;
    this.#uniforms = createUniforms(three);
    this.#createMaterial = defineMaterialFactory(three, this.#uniforms);
  }

  /** Refreshes the shared uniforms and every material's family values from a resolved preset. */
  applyStyle(style: Readonly<StylePreset>): void {
    this.#style = style;
    const params = toonParamsFromStyle(style);
    const u = this.#uniforms;
    u.toonMix.value = params.toonMix;
    u.wrap.value = params.wrap;
    for (let index = 0; index < 4; index++) {
      u.bandThresholds[index].value = params.bandThresholds[index];
    }
    for (let index = 0; index < 5; index++) u.bandValues[index].value = params.bandValues[index];
    u.bandSoftness.value = Math.max(params.bandSoftness, 1e-4);
    u.specularThreshold.value = params.specular.threshold;
    u.specularSoftness.value = Math.max(params.specular.softness, 1e-4);
    u.specularIntensity.value = params.specular.intensity;
    u.shadowTint.value.setStyle(params.shadowTint);
    normalizeToBrightestChannel(u.shadowTint.value);
    u.shadowStrength.value = params.shadowStrength;
    u.minBrightness.value = params.minBrightness;
    u.rimPower.value = params.rim.power;
    u.rimIntensity.value = params.rim.intensity;
    u.rimColor.value.setStyle(params.rim.color);
    u.gradientTop.value = params.gradient.top;
    u.gradientBottom.value = params.gradient.bottom;
    u.group.needsUpdate = true;
    for (const entry of this.#materials.values()) this.#applyFamily(entry);
  }

  /** The shared material for a family and a resolved base color; `release` it when done. */
  acquire(family: MaterialFamilyId, hex: Hex): MeshStandardNodeMaterial {
    const key = `${family}|${hex}`;
    let entry = this.#materials.get(key);
    if (entry === undefined) {
      const wrap = this.#three.TSL.uniform(-1);
      const material = this.#createMaterial(wrap);
      material.name = `toon:${key}`;
      setBaseColor(material, hex);
      if (family === "emissive") material.emissive.setStyle(hex);
      entry = { key, family, material, wrap, references: 0 };
      this.#materials.set(key, entry);
      this.#byMaterial.set(material, entry);
      this.#applyFamily(entry);
    } else if (entry.references === 0) {
      this.#idle--;
    }
    entry.references++;
    return entry.material;
  }

  /** Gives back a material from {@link ToonMaterials.acquire}. */
  release(material: Material): void {
    const entry = this.#byMaterial.get(material);
    if (entry === undefined || entry.references === 0) return;
    entry.references--;
    if (entry.references === 0) {
      this.#idle++;
      if (this.#idle > MAX_IDLE_MATERIALS) this.#disposeIdle();
    }
  }

  /** Number of cached materials, used or idle (tests). */
  get size(): number {
    return this.#materials.size;
  }

  /** Disposes every material. */
  dispose(): void {
    for (const entry of this.#materials.values()) entry.material.dispose();
    this.#materials.clear();
    this.#byMaterial.clear();
    this.#idle = 0;
  }

  #disposeIdle(): void {
    for (const entry of [...this.#materials.values()]) {
      if (entry.references > 0) continue;
      entry.material.dispose();
      this.#materials.delete(entry.key);
      this.#byMaterial.delete(entry.material);
    }
    this.#idle = 0;
  }

  #applyFamily(entry: ToonMaterialEntry): void {
    const familyStyle = this.#style?.materials[entry.family];
    if (familyStyle === undefined) return;
    entry.material.roughness = familyStyle.roughness;
    entry.material.metalness = familyStyle.metalness;
    entry.wrap.value = familyStyle.wrap ?? -1;
  }
}

/** Base color uniforms live on the material so `setBaseColor` can find them. */
const baseColorUniforms = new WeakMap<MeshStandardNodeMaterial, TslUniform<Color>>();

function setBaseColor(material: MeshStandardNodeMaterial, hex: Hex): void {
  baseColorUniforms.get(material)?.value.setStyle(hex);
}

function normalizeToBrightestChannel(color: Color): void {
  const brightest = Math.max(color.r, color.g, color.b, 1e-6);
  color.r /= brightest;
  color.g /= brightest;
  color.b /= brightest;
}

function createUniforms(three: ThreeModule): ToonUniforms {
  const { uniform, sharedUniformGroup } = three.TSL;
  const group = sharedUniformGroup("toyartToon");
  const number = (name: string, value: number) =>
    uniform(value).setGroup(group).setName(`toyart_${name}`);
  const color = (name: string) =>
    uniform(new three.Color("#ffffff")).setGroup(group).setName(`toyart_${name}`);
  return {
    group,
    toonMix: number("toonMix", 0),
    wrap: number("wrap", 0.3),
    bandThresholds: [0, 1, 2, 3].map((index) => number(`bandThreshold${index}`, 1)),
    bandValues: [0, 1, 2, 3, 4].map((index) => number(`bandValue${index}`, 1)),
    bandSoftness: number("bandSoftness", 1e-4),
    specularThreshold: number("specularThreshold", 1),
    specularSoftness: number("specularSoftness", 1e-4),
    specularIntensity: number("specularIntensity", 0),
    shadowTint: color("shadowTint"),
    shadowStrength: number("shadowStrength", 0),
    minBrightness: number("minBrightness", 0),
    rimPower: number("rimPower", 3),
    rimIntensity: number("rimIntensity", 0),
    rimColor: color("rimColor"),
    gradientTop: number("gradientTop", 0),
    gradientBottom: number("gradientBottom", 0),
  };
}

/**
 * Defines the lighting model and material classes for one three.js module and uniform set, and
 * returns a factory for new materials.
 */
function defineMaterialFactory(
  three: ThreeModule,
  u: ToonUniforms,
): (wrap: TslUniform<number>) => MeshStandardNodeMaterial {
  const {
    BRDF_Lambert,
    cbrt,
    diffuseContribution,
    dot,
    float,
    luminance,
    max,
    mix,
    normalView,
    positionGeometry,
    positionViewDirection,
    pow,
    select,
    smoothstep,
    vec3,
  } = three.TSL;

  /** The banded ramp of a wrapped N·L, with the fixed 4-threshold, 5-value layout. */
  const bandRamp = (wrapped: TslNode): TslNode => {
    let ramp: TslNode = u.bandValues[0];
    for (let index = 0; index < 4; index++) {
      const threshold = u.bandThresholds[index];
      const step = smoothstep(
        threshold.sub(u.bandSoftness),
        threshold.add(u.bandSoftness),
        wrapped,
      );
      ramp = mix(ramp, u.bandValues[index + 1], step);
    }
    return ramp;
  };

  class ToyLightingModel extends three.LightingModel implements LightingModel {
    readonly #wrap: TslNode;
    #keyLit: TslNode = float(1);
    #keyNdotL: TslNode = float(1);
    #litReference: TslNode = vec3(0);

    constructor(materialWrap: TslUniform<number>) {
      super();
      this.#wrap = select(materialWrap.lessThan(0), u.wrap, materialWrap);
    }

    #wrapped(dotNL: TslNode): TslNode {
      return dotNL.add(this.#wrap).div(this.#wrap.add(1)).saturate();
    }

    override start(builder: LightingBuilder): void {
      this.#keyLit = float(1).toVar("toyartKeyLit");
      this.#keyNdotL = float(1).toVar("toyartKeyNdotL");
      this.#litReference = vec3(0).toVar("toyartLitReference");
      super.start(builder);
    }

    override direct(data: DirectLightData): void {
      const { lightDirection, lightColor, reflectedLight, lightNode } = data;
      const dotNL = normalView.dot(lightDirection);
      const wrapped = this.#wrapped(dotNL);
      const diffuse = mix(wrapped, bandRamp(wrapped), u.toonMix);
      reflectedLight.directDiffuse.addAssign(
        lightColor.mul(diffuse).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })),
      );

      const halfDirection = lightDirection.add(positionViewDirection).normalize();
      const dotNH = normalView.dot(halfDirection).clamp();
      const blob = smoothstep(
        u.specularThreshold.sub(u.specularSoftness),
        u.specularThreshold.add(u.specularSoftness),
        dotNH,
      ).mul(u.specularIntensity).mul(smoothstep(0, 0.2, dotNL));
      reflectedLight.directSpecular.addAssign(lightColor.mul(blob).mul(1 / Math.PI));

      if (lightNode.light.userData[KEY_LIGHT_FLAG] === true) {
        // The shadow is folded into lightColor; the ratio to the unshadowed color recovers it.
        const unshadowed = lightNode.shadowNode !== null && lightNode.baseColorNode !== undefined
          ? lightNode.baseColorNode
          : lightColor;
        const shadow = lightNode.shadowNode === null
          ? float(1)
          : luminance(lightColor).div(max(luminance(unshadowed), 1e-4)).saturate();
        this.#keyLit.assign(wrapped.mul(shadow));
        this.#keyNdotL.assign(dotNL);
        this.#litReference.addAssign(unshadowed);
      }
    }

    override indirect(builder: LightingBuilder): void {
      const { irradiance, reflectedLight, ambientOcclusion } = builder.context;
      reflectedLight.indirectDiffuse.addAssign(
        irradiance.mul(BRDF_Lambert({ diffuseColor: diffuseContribution })),
      );
      reflectedLight.indirectDiffuse.mulAssign(ambientOcclusion);
    }

    override finish(builder: LightingBuilder): void {
      const { outgoingLight, reflectedLight, irradiance } = builder.context;
      const albedo = BRDF_Lambert({ diffuseColor: diffuseContribution });
      const shade = this.#keyLit.oneMinus();
      const tint = mix(vec3(1), u.shadowTint, u.shadowStrength.mul(shade));
      const diffuse = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse).mul(tint);
      const floor = this.#litReference.add(irradiance).mul(albedo).mul(u.minBrightness);
      const facing = normalView.dot(positionViewDirection).saturate();
      const rim = pow(facing.oneMinus(), u.rimPower)
        .mul(u.rimIntensity)
        .mul(smoothstep(-0.2, 0.4, this.#keyNdotL));
      outgoingLight.assign(
        max(diffuse, floor)
          .add(reflectedLight.directSpecular)
          .add(reflectedLight.indirectSpecular)
          .add(u.rimColor.mul(rim)),
      );
    }
  }

  /** The base color with the vertical OKLab lightness gradient (linear sRGB in and out). */
  const gradientColor = (base: TslNode): TslNode => {
    const height = positionGeometry.y.add(0.5).saturate();
    const offset = mix(u.gradientBottom, u.gradientTop, height);
    // OKLab: lightness is added equally to the cube roots of LMS, so shifting L needs no a/b.
    const lms = vec3(
      dot(vec3(0.4122214708, 0.5363325363, 0.0514459929), base),
      dot(vec3(0.2119034982, 0.6806995451, 0.1073969566), base),
      dot(vec3(0.0883024619, 0.2817188376, 0.6299787005), base),
    );
    const shifted = cbrt(lms).add(offset);
    const cubed = shifted.mul(shifted).mul(shifted);
    const rgb = vec3(
      dot(vec3(4.0767416621, -3.3077115913, 0.2309699292), cubed),
      dot(vec3(-1.2684380046, 2.6097574011, -0.3413193965), cubed),
      dot(vec3(-0.0041960863, -0.7034186147, 1.7076147010), cubed),
    );
    return max(rgb, vec3(0));
  };

  class ToonMaterial extends three.MeshStandardNodeMaterial {
    readonly #wrap: TslUniform<number>;

    constructor(wrap: TslUniform<number>) {
      super();
      this.#wrap = wrap;
      const base = three.TSL.uniform(new three.Color("#ffffff"));
      baseColorUniforms.set(this, base);
      this.colorNode = gradientColor(base);
    }

    /** Called by NodeMaterial when it builds the shader. */
    setupLightingModel(): LightingModel {
      return new ToyLightingModel(this.#wrap);
    }
  }

  return (wrap) => new ToonMaterial(wrap);
}
