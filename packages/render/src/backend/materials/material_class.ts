/**
 * The toy uber-material class (M03 contract §6.1): `MeshStandardNodeMaterial` whose node slots come
 * from a toy graph and whose lighting model is the toy lighting model. One class for every Material
 * Family and kind.
 *
 * Cache-keyed properties are fixed at creation (§0.1 recompile matrix): `roughness = 0.5`,
 * `metalness = 0.5` (non-zero, so the key never flips), `transparent = false`, `side` FrontSide
 * (DoubleSide for cutout and paper particle kinds), `alphaTest = 0`, `vertexColors = false`,
 * `fog = true`. The real roughness and metalness are the `roughnessNode` / `metalnessNode`
 * uniforms. Nothing in this file is reachable from a style change: only creation and
 * {@link ToyMaterialHandle.setMaterialClass} (a Quality switch) assign nodes or `needsUpdate`.
 *
 * @module
 */

import type { LightingModel, MeshStandardNodeMaterial, Texture, TslNode } from "../three_types.ts";
import {
  defineToyLightingModel,
  KEEPS_FLOOR_BELOW,
  NO_CONTACT_SHADOWS,
  TOY_FLOOR_PROPERTY,
} from "./toy_lighting_model.ts";
import {
  buildToyGraph,
  type GraphKey,
  type ToyGraphInputs,
  type ToyVertexStages,
} from "./toy_material.ts";
import { createToyMaterialUniforms, type ToyMaterialUniforms } from "./toy_material_uniforms.ts";
import type { ToyThreeModule } from "./toy_three.ts";
import type { ToySharedUniforms } from "./toy_uniforms.ts";

/** A toy material with its uniforms and graph controls. */
export interface ToyMaterialHandle {
  readonly material: MeshStandardNodeMaterial & { readonly isToyMaterial: true };
  readonly uniforms: ToyMaterialUniforms;
  /** The graph it currently uses. */
  readonly graph: GraphKey;
  /** Swaps the graph to another material class (Quality switches only, U3). */
  setMaterialClass(materialClass: "lite" | "full"): void;
  /** Swaps the base color map of a `solidTextured` material (hot reload of its texture only, M04). */
  setMap(map: Texture | null): void;
}

/** Creates toy materials for one three.js module and shared uniform set (inputs: the map, M04). */
export type ToyMaterialFactory = (graph: GraphKey, inputs?: ToyGraphInputs) => ToyMaterialHandle;

/** Graph inputs of materials without a map. */
const NO_INPUTS: ToyGraphInputs = { map: null };

/** Whether a kind renders both faces. */
function isDoubleSided(kind: GraphKey["kind"]): boolean {
  return kind === "cutoutFront" || kind === "cutoutEdge" || kind === "particlePaper";
}

/** Defines the ToyMaterial class for one module and uniform set, and returns its factory. */
export function defineToyMaterialFactory(
  three: ToyThreeModule,
  shared: ToySharedUniforms,
  stages: ToyVertexStages,
): ToyMaterialFactory {
  const ToyLightingModel = defineToyLightingModel(three, shared);

  class ToyMaterial extends three.MeshStandardNodeMaterial {
    readonly isToyMaterial = true as const;
    readonly #uniforms: ToyMaterialUniforms;
    #inputs: ToyGraphInputs;
    #graph: GraphKey;

    constructor(graph: GraphKey, uniforms: ToyMaterialUniforms, inputs: ToyGraphInputs) {
      super();
      this.#uniforms = uniforms;
      this.#inputs = inputs;
      this.#graph = graph;
      this.roughness = 0.5;
      this.metalness = 0.5;
      this.transparent = false;
      this.side = isDoubleSided(graph.kind) ? three.DoubleSide : three.FrontSide;
      this.alphaTest = 0;
      this.vertexColors = false;
      this.fog = true;
      this.#assignGraph();
    }

    get graph(): GraphKey {
      return this.#graph;
    }

    /** Called by NodeMaterial when it builds the shader. */
    setupLightingModel(): LightingModel {
      return new ToyLightingModel(this.#uniforms, this.#graph.materialClass, this.#graph.kind);
    }

    setMaterialClass(materialClass: "lite" | "full"): void {
      if (this.#graph.materialClass === materialClass) return;
      this.#graph = { ...this.#graph, materialClass };
      this.#assignGraph();
      this.needsUpdate = true;
    }

    setMap(map: Texture | null): void {
      if (this.#inputs.map === map) return;
      this.#inputs = { map };
      this.#assignGraph();
      this.needsUpdate = true;
    }

    #assignGraph(): void {
      const graph = buildToyGraph(
        three.TSL,
        shared,
        this.#uniforms,
        this.#graph,
        stages,
        this.#inputs,
      );
      this.colorNode = graph.colorNode;
      this.normalNode = graph.normalNode;
      this.emissiveNode = graph.emissiveNode;
      this.roughnessNode = graph.roughnessNode;
      this.metalnessNode = graph.metalnessNode;
      this.positionNode = graph.positionNode;
      this.maskNode = graph.maskNode;
    }
  }

  return (graph, inputs = NO_INPUTS) => {
    const uniforms = createToyMaterialUniforms(three);
    const material = new ToyMaterial(graph, uniforms, inputs);
    return {
      material,
      uniforms,
      get graph() {
        return material.graph;
      },
      setMaterialClass: (materialClass) => material.setMaterialClass(materialClass),
      setMap: (map) => material.setMap(map),
    };
  };
}

/**
 * The `floor` MRT output node (§8.1, §7.4) for the post pipeline's scene pass, which blends this
 * attachment with each material's own blending:
 *
 * - toy materials write their shadow floor (`litReference · minBrightness`, alpha 1);
 * - materials flagged {@link KEEPS_FLOOR_BELOW} (blob shadows) write alpha 0 and keep the floor of
 *   the surface below, so stage 1 bounds blob plus cast shadow plus AO;
 * - every other material (outline hulls, the sky) writes floor 0 with its own output alpha, so it
 *   clears the floor where it covers: an ink outline over the board must stay dark, not be lifted
 *   to the board's floor.
 */
export function createToyFloorOutput(three: ToyThreeModule): TslNode {
  const { Fn, output, property, vec4 } = three.TSL;
  return Fn((builder) => {
    const material = builder.material;
    if (material?.isToyMaterial === true) return vec4(property("vec3", TOY_FLOOR_PROPERTY), 1);
    if (material?.userData[KEEPS_FLOOR_BELOW] === true) return vec4(0, 0, 0, 0);
    return vec4(0, 0, 0, output.w);
  })();
}

/**
 * The `normal` MRT output node for the post pipeline's scene pass: the view normal, with alpha 1
 * where the surface receives screen-space contact shadows (M21 §8.2, `ultra`) and 0 on materials
 * flagged {@link NO_CONTACT_SHADOWS}. AO and edge ink read only the normal's xyz; alpha 1 is what
 * three writes for a vec3 output, so only the flagged materials change.
 */
export function createToyNormalOutput(three: ToyThreeModule): TslNode {
  const { Fn, normalView, vec4 } = three.TSL;
  return Fn((builder) => {
    const receives = builder.material?.userData[NO_CONTACT_SHADOWS] === true ? 0 : 1;
    return vec4(normalView, receives);
  })();
}
