/**
 * The §11.4 mesh rules: every generated toy passes, each broken rule is found, and TAE7101 lists
 * every error at once.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { Document } from "@gltf-transform/core";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { assertMeshRules, checkMeshRules, type RuleFinding } from "./mesh_rules.ts";
import { buildToyDocument } from "./toys/toy_document.ts";
import { feltRugModel, toyCrateModel } from "./toys/prop_models.ts";
import { addRoundedBox, createPart } from "./toys/toy_geometry.ts";
import { windupMouseModel } from "./toys/windup_mouse_model.ts";
import { windupToyModel } from "./toys/windup_toy_model.ts";

const errors = (findings: readonly RuleFinding[]) => findings.filter((f) => f.level === "error");
const toy = () => buildToyDocument(windupToyModel("char-windup-toy", false));
const has = (findings: readonly RuleFinding[], level: string, text: string) =>
  findings.some((f) => f.level === level && f.message.includes(text));

Deno.test("every generated toy passes the mesh rules without errors or warnings", () => {
  const models = [
    windupToyModel("char-windup-toy", false),
    windupToyModel("char-windup-player", true),
    windupMouseModel(),
    toyCrateModel("prop-toy-crate"),
    feltRugModel(),
  ];
  for (const model of models) {
    const findings = checkMeshRules(buildToyDocument(model), `${model.name}.glb`);
    assertEquals(findings.filter((f) => f.level !== "info"), [], model.name);
  }
});

Deno.test("scene structure: one root, root scale 1, no negative scale", () => {
  const document = toy();
  const scene = document.getRoot().listScenes()[0];
  scene.addChild(document.createNode("extra"));
  scene.listChildren()[0].setScale([2, 2, 2]);
  document.getRoot().listNodes().find((n) => n.getName() === "head")!.setScale([1, -1, 1]);
  const findings = checkMeshRules(document, "char-x.glb");
  assert(has(findings, "error", "2 root nodes"));
  assert(has(findings, "error", "root scale must be 1"));
  assert(has(findings, "error", "negative scale"));
});

Deno.test("skins: influences, bone count, root name, kebab names, rest pose = bind pose", () => {
  const document = toy();
  const primitive = document.getRoot().listMeshes()[0].listPrimitives()[0];
  primitive.setAttribute("JOINTS_1", primitive.getAttribute("JOINTS_0"));
  const nodes = document.getRoot().listNodes();
  nodes.find((n) => n.getName() === "root")!.setName("base");
  nodes.find((n) => n.getName() === "foot-l")!.setName("FootL");
  nodes.find((n) => n.getName() === "head")!.setTranslation([0, 0.5, 0]);
  const skin = document.getRoot().listSkins()[0];
  for (let i = 0; i < 60; i++) skin.addJoint(document.createNode(`extra-${i}`));
  const findings = checkMeshRules(document, "char-x.glb");
  assert(has(findings, "error", "more than 4 bone influences"));
  assert(has(findings, "error", "66 bones"));
  assert(has(findings, "error", 'skeleton root is "base"'));
  assert(has(findings, "error", "lower-case kebab"));
  assert(has(findings, "error", "rest pose differs from the bind pose"));
});

Deno.test("clips: CUBICSPLINE and non-kebab names are errors, unknown kebab names warn", () => {
  const document = toy();
  const [idle, walk, run] = document.getRoot().listAnimations();
  idle.listSamplers()[0].setInterpolation("CUBICSPLINE");
  walk.setName("Walk Cycle");
  run.setName("dance");
  const findings = checkMeshRules(document, "char-x.glb");
  assert(has(findings, "error", "bake to linear at 30 fps"));
  assert(has(findings, "error", "clip names are lower-case kebab"));
  assert(has(findings, "warning", '"dance" is not an asset-authoring clip name'));
  assert(!has(findings, "warning", '"fidget-'));
});

Deno.test("materials: count limits, metallic warning, family prefix info, hex color warning", () => {
  const document = buildToyDocument(toyCrateModel("prop-crate"));
  const material = document.getRoot().listMaterials()[0];
  material.setExtras({}).setName("glossyPlastic_shell").setMetallicFactor(0.5);
  for (let i = 0; i < 3; i++) document.createMaterial(`extra-${i}`);
  const findings = checkMeshRules(document, "prop-crate.glb");
  assert(has(findings, "error", "4 materials; at most 3 per prop"));
  assert(has(findings, "warning", "metallicFactor 0.5"));
  assert(has(findings, "info", 'family "glossyPlastic" from the name prefix'));
  assert(has(findings, "warning", "set extras.toyart.color to a Palette Slot"));
});

Deno.test("triangle budgets warn by file prefix", () => {
  const part = createPart();
  addRoundedBox(part, { size: [1, 1, 1], center: [0, 0.5, 0], radius: 0.1, flatSegments: 20 });
  const document: Document = buildToyDocument({
    name: "prop-dense",
    primitives: [{ material: { name: "wood_box", family: "wood", color: "wood" }, part }],
  });
  assert(has(checkMeshRules(document, "source/prop-dense.glb"), "warning", "prop budget of 3000"));
  assertEquals(errors(checkMeshRules(document, "source/kit-dense.glb")).length, 0);
});

Deno.test("assertMeshRules reports every error at once as TAE7101", () => {
  const document = toy();
  document.getRoot().listScenes()[0].addChild(document.createNode("extra"));
  document.getRoot().listAnimations()[0].setName("Idle");
  const error = assertThrows(() => assertMeshRules(document, "char-x.glb"), ToyArtError);
  assert(isToyArtError(error, "TAE7101"));
  assertEquals(error.problems.length, 2);
  assert(error.what.includes("char-x.glb"));
});
