/**
 * The toy lighting model (a TSL `LightingModel` subclass; principles.md §5, M03 contract §6.3).
 * `materials/toy_lighting_math.ts` is the same math on the CPU (tests).
 *
 * Per light (`direct`):
 *   wrapped  = saturate((N·L + wrap) / (1 + wrap))                 wrap = the family's wrap
 *   bandIn   = saturate((N·L + shadingWrap) / (1 + shadingWrap))   the wrap the bands were tuned on
 *   diffuse  = mix(color · wrapped, unshadowed · bandRamp(bandIn · keyShadow), toonMix) · (1 − 0.5 m)
 *   specular = mix(soft lobe, toon blob, toonMix) · intensity · specularWeight · mix(1, base, m)
 *   sheen    = pow(1 − N·V, 2 + 6 · sheenRoughness) · amount · lighten(base) · wrapped   (full class)
 * After all lights (`finish`, principles.md §3.4 and §7):
 *   s      = 1 − keyShadow · keyWrapped
 *   color  = diffuse · mix(1, shadowTint, shadowStrength · s)
 *   color  = max(color, litReference · minBrightness)          shadows never drop below the floor
 *   color += specular + sheen + rimColor · rim · rimScale · smoothstep(maskLow, maskHigh, keyN·L)
 * Indirect (M21 §5.2, `environment_term.ts`): three's hemisphere + ambient irradiance mixed toward
 * the SH probe by `lighting.environment.intensity`; mesh kinds add the environment reflection.
 * The floor (`litReference · minBrightness`) is also written to the `toyartFloor` property, which
 * the post pipeline's `floor` MRT channel reads (§8.1).
 *
 * The `lite` material class drops sheen and clearcoat (the specular lobe keeps the family's own
 * roughness); it is the only graph difference between Quality Presets (§6.1).
 *
 * @module
 */

import type { DirectLightData, LightingBuilder, LightingModel, TslNode } from "../three_types.ts";
import type { ToyMaterialUniforms } from "./toy_material_uniforms.ts";
import type { ToyThreeModule } from "./toy_three.ts";
import type { ToySharedUniforms } from "./toy_uniforms.ts";
import type { ToyGraphKind } from "./toy_material.ts";
import {
  environmentIrradianceNode,
  environmentReflectionNode,
  reflectsEnvironment,
} from "./environment_term.ts";

/** `userData` flag that marks the key light for the lighting model. */
export const KEY_LIGHT_FLAG = "toyartKeyLight";
/** The fragment property every toy graph writes its shadow floor to (the `floor` MRT channel). */
export const TOY_FLOOR_PROPERTY = "toyartFloor";
/** `material.userData` flag of materials that keep the `floor` of the surface below (blob shadows). */
export const KEEPS_FLOOR_BELOW = "toyartKeepsFloorBelow";
/**
 * `material.userData` flag of materials that receive no screen-space contact shadows (M21 §8.2):
 * grass, whose blades would shadow each other across the whole field.
 */
export const NO_CONTACT_SHADOWS = "toyartNoContactShadows";

/** A lighting model class bound to one three.js module and uniform set. */
export type ToyLightingModelClass = new (
  material: ToyMaterialUniforms,
  materialClass: "lite" | "full",
  /** The graph kind (M21: only mesh kinds reflect the environment map). Default `solid`. */
  kind?: ToyGraphKind,
) => LightingModel;

/** Defines the toy lighting model class for one three.js module and shared uniform set. */
export function defineToyLightingModel(
  three: ToyThreeModule,
  u: ToySharedUniforms,
): ToyLightingModelClass {
  const tsl = three.TSL;
  const {
    BRDF_Lambert,
    diffuseColor,
    float,
    luminance,
    max,
    mix,
    normalView,
    positionViewDirection,
    pow,
    property,
    smoothstep,
    vec3,
  } = tsl;

  /** The banded ramp of an N·L input, with the fixed 4-threshold, 5-value layout. */
  const bandRamp = (input: TslNode): TslNode => {
    let ramp: TslNode = u.bandValues[0];
    for (let index = 0; index < 4; index++) {
      const threshold = u.bandThresholds[index];
      const step = smoothstep(threshold.sub(u.bandSoftness), threshold.add(u.bandSoftness), input);
      ramp = mix(ramp, u.bandValues[index + 1], step);
    }
    return ramp;
  };

  const wrap = (dotNL: TslNode, amount: TslNode): TslNode =>
    dotNL.add(amount).div(amount.add(1)).saturate();

  class ToyLightingModel extends three.LightingModel implements LightingModel {
    readonly #m: ToyMaterialUniforms;
    readonly #full: boolean;
    /** Whether the environment map reflects in this graph (meshes; not cutouts or particles). */
    readonly #reflects: boolean;
    #keyLit: TslNode = float(1);
    #keyNdotL: TslNode = float(1);
    #litReference: TslNode = vec3(0);

    constructor(
      material: ToyMaterialUniforms,
      materialClass: "lite" | "full",
      kind: ToyGraphKind = "solid",
    ) {
      super();
      this.#m = material;
      this.#full = materialClass === "full";
      this.#reflects = reflectsEnvironment(kind);
    }

    override start(builder: LightingBuilder): void {
      this.#keyLit = float(1).toVar("toyartKeyLit");
      this.#keyNdotL = float(1).toVar("toyartKeyNdotL");
      this.#litReference = vec3(0).toVar("toyartLitReference");
      super.start(builder);
    }

    override direct(data: DirectLightData): void {
      const { lightDirection, lightColor, reflectedLight, lightNode } = data;
      const m = this.#m;
      const albedo = diffuseColor.rgb;
      const dotNL = normalView.dot(lightDirection);
      const wrapped = wrap(dotNL, m.wrap);
      const bandIn = wrap(dotNL, u.shadingWrap);
      const isKey = lightNode.light.userData[KEY_LIGHT_FLAG] === true;
      // The shadow is folded into lightColor; the ratio to the unshadowed color recovers it.
      const shadowed = lightNode.shadowNode !== null && lightNode.baseColorNode !== undefined;
      const unshadowed = shadowed && lightNode.baseColorNode !== undefined
        ? lightNode.baseColorNode
        : lightColor;
      const keyShadow = isKey && shadowed
        ? luminance(lightColor).div(max(luminance(unshadowed), 1e-4)).saturate()
        : float(1);
      const metalTerm = m.metalness.mul(-0.5).add(1);
      const diffuse = mix(
        lightColor.mul(wrapped),
        unshadowed.mul(bandRamp(bandIn.mul(keyShadow))),
        u.toonMix,
      ).mul(metalTerm);
      reflectedLight.directDiffuse.addAssign(diffuse.mul(BRDF_Lambert({ diffuseColor: albedo })));

      const halfDirection = lightDirection.add(positionViewDirection).normalize();
      const dotNH = normalView.dot(halfDirection).saturate();
      const coat = this.#full ? m.clearcoatAmount.saturate() : float(0);
      const roughness = mix(m.roughness, m.clearcoatRoughness, coat);
      const exponent = float(2).div(max(roughness.mul(roughness), 0.004)).sub(2);
      const soft = pow(dotNH, exponent).mul(roughness.oneMinus());
      const softness = this.#full
        ? u.specularSoftness.add(m.clearcoatRoughness.mul(0.1))
        : u.specularSoftness;
      const toon = smoothstep(
        u.specularThreshold.sub(softness),
        u.specularThreshold.add(softness),
        dotNH,
      );
      const tint = mix(vec3(1), albedo, m.metalness);
      const specular = mix(soft, toon, u.toonMix)
        .mul(u.specularIntensity)
        .mul(m.specularWeight)
        .mul(smoothstep(0, 0.2, dotNL));
      reflectedLight.directSpecular.addAssign(
        lightColor.mul(tint).mul(specular).mul(1 / Math.PI),
      );

      if (this.#full) {
        const facing = normalView.dot(positionViewDirection).saturate();
        const sheen = pow(facing.oneMinus(), m.sheenRoughness.mul(6).add(2))
          .mul(m.sheenAmount)
          .mul(wrapped);
        const lightened = albedo.add(vec3(1).sub(albedo).mul(m.sheenLighten));
        reflectedLight.directSpecular.addAssign(
          lightColor.mul(lightened).mul(sheen).mul(1 / Math.PI),
        );
      }

      if (isKey) {
        this.#keyLit.assign(wrapped.mul(keyShadow));
        this.#keyNdotL.assign(dotNL);
        this.#litReference.addAssign(unshadowed);
      }
    }

    override indirect(builder: LightingBuilder): void {
      const { irradiance, reflectedLight, ambientOcclusion } = builder.context;
      // M21 §5.2: hemisphere + ambient mixed toward the SH probe by uniforms (environment_term.ts).
      reflectedLight.indirectDiffuse.addAssign(
        environmentIrradianceNode(three, irradiance).mul(
          BRDF_Lambert({ diffuseColor: diffuseColor.rgb }),
        ),
      );
      reflectedLight.indirectDiffuse.mulAssign(ambientOcclusion);
      if (this.#reflects) {
        const m = this.#m;
        const coat = this.#full ? m.clearcoatAmount.saturate() : null;
        reflectedLight.indirectSpecular.addAssign(environmentReflectionNode(three, {
          roughness: coat === null ? null : mix(m.roughness, m.clearcoatRoughness, coat),
          specularWeight: m.specularWeight,
          metalness: m.metalness,
          albedo: diffuseColor.rgb,
        }));
      }
    }

    override finish(builder: LightingBuilder): void {
      const { outgoingLight, reflectedLight, irradiance } = builder.context;
      const m = this.#m;
      const albedo = BRDF_Lambert({ diffuseColor: diffuseColor.rgb });
      const shade = this.#keyLit.oneMinus();
      const tint = mix(vec3(1), u.shadowTint, u.shadowStrength.mul(shade));
      const diffuse = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse).mul(tint);
      const floor = this.#litReference.add(irradiance).mul(albedo).mul(u.minBrightness);
      property("vec3", TOY_FLOOR_PROPERTY).assign(floor);
      const facing = normalView.dot(positionViewDirection).saturate();
      const rim = pow(facing.oneMinus(), u.rimPower)
        .mul(u.rimIntensity)
        .mul(m.rimScale)
        .mul(smoothstep(u.rimMaskLow, u.rimMaskHigh, this.#keyNdotL));
      outgoingLight.assign(
        max(diffuse, floor)
          .add(reflectedLight.directSpecular)
          .add(reflectedLight.indirectSpecular)
          .add(u.rimColor.mul(rim)),
      );
    }
  }

  return ToyLightingModel;
}
