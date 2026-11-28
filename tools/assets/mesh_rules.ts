/**
 * The asset-authoring mesh rules the importer enforces (M04 §11.4): every error is collected and
 * reported at once as TAE7101 (one problem per broken rule and place); warnings and infos are
 * returned for the import report.
 *
 * @module
 */

import type { Document, Node } from "@gltf-transform/core";
import { assetsErrors } from "@toyart/assets";
import type { ValidationProblem } from "@toyart/core";
import { countTriangles, resolveMaterial } from "./mesh_meta.ts";
import { invert, multiply } from "./vendor/gltf_transform/gl_matrix.ts";

/** One rule finding: severity, where (a glTF path) and what. */
export interface RuleFinding {
  readonly level: "error" | "warning" | "info";
  readonly path: string;
  readonly message: string;
}

/** Kebab names (bones, clips). */
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Clip names from asset-authoring.md (`fidget-1..n` separately). */
const KNOWN_CLIPS: readonly string[] = [
  "idle",
  "walk",
  "run",
  "jump-start",
  "jump-air",
  "fall",
  "land",
  "hurt",
  "interact",
  "victory",
];
/** Most bones per skin. */
const MAX_BONES = 64;
/** Largest metallic factor of a toy material. */
const MAX_METALLIC = 0.3;
/** Rest = bind tolerance per matrix element. */
const REST_TOLERANCE = 1e-4;
/** Triangle budgets by file-name prefix (asset-authoring.md). */
const TRIANGLE_BUDGETS: readonly { prefix: string; budget: number; label: string }[] = [
  { prefix: "char-", budget: 12_000, label: "character (Player budget)" },
  { prefix: "npc-", budget: 8_000, label: "NPC" },
  { prefix: "prop-", budget: 3_000, label: "prop" },
  { prefix: "kit-", budget: 3_000, label: "kit piece" },
];

/** Scene structure: one root node per scene, root scale 1, no negative scale anywhere. */
function checkNodes(document: Document, findings: RuleFinding[]): void {
  document.getRoot().listScenes().forEach((scene, s) => {
    const roots = scene.listChildren();
    if (roots.length !== 1) {
      findings.push({
        level: "error",
        path: `scenes[${s}]`,
        message:
          `has ${roots.length} root nodes; export one root node (parent everything under one empty)`,
      });
    }
    for (const root of roots) {
      if (root.getScale().some((v) => Math.abs(v - 1) > 1e-6)) {
        findings.push({
          level: "error",
          path: `node "${root.getName()}"`,
          message: "root scale must be 1; apply the scale before export",
        });
      }
    }
  });
  for (const node of document.getRoot().listNodes()) {
    if (node.getScale().some((v) => v < 0)) {
      findings.push({
        level: "error",
        path: `node "${node.getName()}"`,
        message: "negative scale; apply transforms (mirrored meshes flip their winding)",
      });
    }
  }
}

/** Influences: no JOINTS_1/WEIGHTS_1 (at most 4 per vertex). */
function checkInfluences(document: Document, findings: RuleFinding[]): void {
  for (const mesh of document.getRoot().listMeshes()) {
    mesh.listPrimitives().forEach((primitive, p) => {
      if (
        primitive.getAttribute("JOINTS_1") !== null || primitive.getAttribute("WEIGHTS_1") !== null
      ) {
        findings.push({
          level: "error",
          path: `mesh "${mesh.getName()}".primitives[${p}]`,
          message: "more than 4 bone influences per vertex; limit influences to 4 on export",
        });
      }
    });
  }
}

/** The topmost joint of a skin (the one whose parent is not a joint). */
function skeletonRoot(joints: readonly Node[]): Node | undefined {
  return joints.find((joint) => !joints.includes(joint.getParentNode() as Node));
}

/** Skins: ≤ 64 bones, root named "root", kebab bone names, rest pose = bind pose. */
function checkSkins(document: Document, findings: RuleFinding[]): void {
  const skinnedNodes = document.getRoot().listNodes().filter((node) => node.getSkin() !== null);
  for (const node of skinnedNodes) {
    const skin = node.getSkin()!;
    const joints = skin.listJoints();
    const path = `skin "${skin.getName()}"`;
    if (joints.length > MAX_BONES) {
      findings.push({
        level: "error",
        path,
        message: `${joints.length} bones; at most ${MAX_BONES}`,
      });
    }
    const root = skeletonRoot(joints);
    if (root !== undefined && root.getName() !== "root") {
      findings.push({
        level: "error",
        path,
        message: `skeleton root is "${root.getName()}"; name it "root"`,
      });
    }
    for (const joint of joints) {
      if (!KEBAB.test(joint.getName())) {
        findings.push({
          level: "error",
          path: `${path} bone "${joint.getName()}"`,
          message: 'bone names are lower-case kebab ("hips", "foot-l", "tail-1")',
        });
      }
    }
    const meshInverse = invert(new Array(16).fill(0), node.getWorldMatrix());
    const inverseBind = skin.getInverseBindMatrices();
    joints.forEach((joint, j) => {
      if (meshInverse === null || inverseBind === null) return;
      const product = multiply(new Array(16).fill(0), meshInverse, joint.getWorldMatrix());
      multiply(product, product, inverseBind.getElement(j, []));
      const identity = product.every((v, k) =>
        Math.abs(v - (k % 5 === 0 ? 1 : 0)) <= REST_TOLERANCE
      );
      if (!identity) {
        findings.push({
          level: "error",
          path: `${path} bone "${joint.getName()}"`,
          message:
            "rest pose differs from the bind pose; apply the armature's rest pose before export",
        });
      }
    });
  }
}

/** Clips: LINEAR or STEP samplers; names from asset-authoring or kebab. */
function checkClips(document: Document, findings: RuleFinding[]): void {
  for (const animation of document.getRoot().listAnimations()) {
    const name = animation.getName();
    const path = `animation "${name}"`;
    if (animation.listSamplers().some((s) => s.getInterpolation() === "CUBICSPLINE")) {
      findings.push({
        level: "error",
        path,
        message: "CUBICSPLINE interpolation; bake to linear at 30 fps",
      });
    }
    if (!KEBAB.test(name)) {
      findings.push({
        level: "error",
        path,
        message: 'clip names are lower-case kebab ("walk", "jump-air")',
      });
    } else if (!KNOWN_CLIPS.includes(name) && !/^fidget-\d+$/.test(name)) {
      findings.push({
        level: "warning",
        path,
        message: `"${name}" is not an asset-authoring clip name (${
          KNOWN_CLIPS.join(", ")
        }, fidget-n)`,
      });
    }
  }
}

/** Materials: count per kind, metallic factor, family and color mapping. */
function checkMaterials(document: Document, findings: RuleFinding[]): void {
  const materials = document.getRoot().listMaterials();
  const skinned = document.getRoot().listSkins().length > 0;
  const limit = skinned ? 6 : 3;
  if (materials.length > limit) {
    findings.push({
      level: "error",
      path: "materials",
      message: `${materials.length} materials; at most ${limit} per ${
        skinned ? "character" : "prop"
      }`,
    });
  }
  for (const material of materials) {
    const path = `material "${material.getName()}"`;
    if (material.getMetallicFactor() > MAX_METALLIC) {
      findings.push({
        level: "warning",
        path,
        message: `metallicFactor ${material.getMetallicFactor()} > ${MAX_METALLIC}`,
      });
    }
    for (const note of resolveMaterial(material).notes) {
      findings.push({ level: note.level, path, message: note.message });
    }
  }
}

/** Triangle budget by the file name's prefix. */
function checkBudget(document: Document, file: string, findings: RuleFinding[]): void {
  const base = file.replaceAll("\\", "/").split("/").pop() ?? file;
  const rule = TRIANGLE_BUDGETS.find((r) => base.startsWith(r.prefix));
  const triangles = countTriangles(document);
  if (rule !== undefined && triangles > rule.budget) {
    findings.push({
      level: "warning",
      path: "triangles",
      message: `${triangles} triangles exceed the ${rule.label} budget of ${rule.budget}`,
    });
  }
}

/** Every finding of the §11.4 rules for `document` (the source file name picks the budget). */
export function checkMeshRules(document: Document, file: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  checkNodes(document, findings);
  checkInfluences(document, findings);
  checkSkins(document, findings);
  checkClips(document, findings);
  checkMaterials(document, findings);
  checkBudget(document, file, findings);
  return findings;
}

/** Throws TAE7101 listing every error finding; returns the warnings and infos otherwise. */
export function assertMeshRules(document: Document, file: string): RuleFinding[] {
  const findings = checkMeshRules(document, file);
  const problems: ValidationProblem[] = findings.filter((f) => f.level === "error")
    .map((f) => ({ path: f.path, message: f.message }));
  if (problems.length > 0) {
    throw assetsErrors.meshRulesViolated({ file, count: problems.length }, problems);
  }
  return findings;
}
