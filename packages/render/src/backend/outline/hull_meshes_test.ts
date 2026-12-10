/**
 * Outline hulls (REN-09, M03 contract §7.1): which Entities get hulls per Quality Preset and
 * `styleOverride.outline`, per-role opacity from the style weights (never `visible`), the outline
 * color, and that a hull is a child of its object (so it inherits transform, offset and feelPose).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { defaultRenderAccessibility } from "../../accessibility.ts";
import type { ReadabilityRole } from "../../components/readability.ts";
import { hullRolesFor, OUTLINE_MIN_LIGHTNESS } from "../../outline/outline_params.ts";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { linearColorToOklab } from "../color_math.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { recordingThree } from "../three_stand_in.ts";
import type { BufferGeometry, Mesh } from "../three_types.ts";
import { Hulls, type HullTarget } from "./hull_meshes.ts";
import { renderPassTagOf } from "../passes/render_pass_tags.ts";

/** A fake drawn object that keeps its children. */
function fakeObject(): Mesh & { children: unknown[] } {
  const children: unknown[] = [];
  return {
    children,
    geometry: { name: "geometry" } as unknown as BufferGeometry,
    add(child: unknown) {
      children.push(child);
      (child as { parent: unknown }).parent = this;
      return this;
    },
  } as unknown as Mesh & { children: unknown[] };
}

function setup(spec: "diorama" | "storybook" = "diorama", roles = hullRolesFor("all")) {
  const { three, recorder } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const fixture = styleFixture(spec);
  const hulls = new Hulls(three, roles);
  let nextId = 1;
  const target = (
    role: ReadabilityRole,
    outline: HullTarget["outline"] = "auto",
    colorRef = "coral",
  ): HullTarget & { object: Mesh & { children: unknown[] } } => ({
    id: nextId++,
    object: fakeObject(),
    role,
    outline,
    materialEntry: materials.acquireEntry({
      family: "vinyl",
      colorRef,
      roleClass: role === "environment" ? "environment" : "gameplay",
      parallaxLayer: -1,
      rimScale: 1,
      kind: "solid",
    }),
  });
  const applyStyle = () => {
    uniforms.upload(fixture.style, 1);
    materials.applyStyle(uniforms, fixture.style);
    hulls.applyStyle(uniforms);
  };
  return { hulls, target, applyStyle, recorder, fixture, uniforms };
}

Deno.test("every gameplay role gets a hull on medium/high; environment none", () => {
  const { hulls, target } = setup();
  for (const role of ["character", "player", "interactive", "collectible", "hazard"] as const) {
    const t = target(role);
    hulls.update(t);
    assert(hulls.hullOf(t) !== undefined, role);
  }
  const ground = target("environment");
  hulls.update(ground);
  assertEquals(hulls.hullOf(ground), undefined);
  assertEquals(hulls.count, 5);
});

Deno.test("low keeps hulls for player, collectible and hazard only; switching back restores them", () => {
  const { hulls, target } = setup();
  const targets = (["character", "player", "interactive", "collectible", "hazard"] as const).map(
    (role) => target(role),
  );
  for (const t of targets) hulls.update(t);
  hulls.setRoles(hullRolesFor("limited"));
  assertEquals(targets.map((t) => hulls.hullOf(t) !== undefined), [false, true, false, true, true]);
  hulls.setRoles(hullRolesFor("all"));
  assertEquals(hulls.count, 5);
});

Deno.test("styleOverride.outline: always adds a hull even on environment at full opacity; never removes it", () => {
  const { hulls, target, applyStyle } = setup();
  const prop = target("environment", "always");
  const hero = target("player", "never");
  hulls.update(prop);
  hulls.update(hero);
  assert(hulls.hullOf(prop) !== undefined);
  assertEquals(hulls.hullOf(hero), undefined);
  applyStyle();
  assertAlmostEquals(hulls.hullMaterialOf(prop)!.opacity.value, 0.8, 1e-9, "Diorama opacity 0.8");
});

Deno.test("Storybook fades characters' hulls to 0 by uniform; nothing touches visible", () => {
  const { hulls, target, applyStyle, recorder, fixture } = setup("diorama");
  const npc = target("character");
  const coin = target("collectible", "auto", "sunflower");
  const hero = target("player");
  for (const t of [npc, coin, hero]) hulls.update(t);
  applyStyle();
  assertAlmostEquals(hulls.hullMaterialOf(npc)!.opacity.value, 0.8, 1e-9);
  assertAlmostEquals(hulls.hullMaterialOf(hero)!.opacity.value, 0.9, 1e-9, "playerOpacity");
  recorder.armed = true;
  fixture.style.set("storybook");
  fixture.simulation.step(1);
  applyStyle();
  recorder.armed = false;
  assertEquals(hulls.hullMaterialOf(npc)!.opacity.value, 0, "characters are off in Storybook");
  assertAlmostEquals(hulls.hullMaterialOf(coin)!.opacity.value, 0.9, 1e-9);
  assertEquals(hulls.count, 3, "the hidden hull stays in the scene");
  assertEquals(recorder.events.filter((event) => /visible|add\(\)|remove|^new /.test(event)), []);
});

Deno.test("hull color: base color darkened and hue-pulled, never below L 0.22", () => {
  const { hulls, target, applyStyle } = setup();
  const coin = target("collectible", "auto", "sunflower");
  const dark = target("hazard", "auto", "#101010");
  hulls.update(coin);
  hulls.update(dark);
  applyStyle();
  const lab = new Float64Array(3);
  linearColorToOklab(coin.materialEntry!.handle.uniforms.baseColor.value, lab);
  const base = lab[0];
  linearColorToOklab(hulls.hullMaterialOf(coin)!.color.value, lab);
  // Within the sRGB gamut clip of the more saturated outline color.
  assertAlmostEquals(lab[0], Math.max(base * 0.45, OUTLINE_MIN_LIGHTNESS), 0.02);
  assert(lab[0] < base - 0.3, "clearly darker than the coin");
  linearColorToOklab(hulls.hullMaterialOf(dark)!.color.value, lab);
  assertAlmostEquals(lab[0], OUTLINE_MIN_LIGHTNESS, 1e-6);
});

Deno.test("a hull is a child of its object sharing its geometry, so it inherits the visual pose", () => {
  const { hulls, target } = setup();
  const hero = target("player");
  hulls.update(hero);
  const hull = hulls.hullOf(hero)!;
  assertEquals(renderPassTagOf(hull), "outline", "tagged for the pass report (M24 §4.2)");
  assertEquals(hero.object.children.length, 1);
  assertStrictEquals(hero.object.children[0], hull);
  assertStrictEquals(hull.geometry, hero.object.geometry);
  const squashed = { name: "other" } as unknown as BufferGeometry;
  (hero.object as { geometry: BufferGeometry }).geometry = squashed;
  hulls.update(hero);
  assertStrictEquals(hull.geometry, squashed, "a geometry swap rebinds the hull");
  hulls.remove(hero);
  assertEquals(hulls.count, 0);
});

Deno.test("style writes skip unchanged Frames; a new hull material is still written", () => {
  const { hulls, target, applyStyle, uniforms } = setup();
  const npc = target("character");
  hulls.update(npc);
  applyStyle();
  const handle = hulls.hullMaterialOf(npc)!;
  handle.opacity.value = 0.123; // a marker no style write would produce
  hulls.applyStyle(uniforms); // same revision: nothing to write
  assertEquals(handle.opacity.value, 0.123);
  const coin = target("collectible", "auto", "sunflower");
  hulls.update(coin); // a new hull material appears between style changes
  hulls.applyStyle(uniforms);
  assertAlmostEquals(hulls.hullMaterialOf(coin)!.opacity.value, 0.8, 1e-9, "new: written");
});

Deno.test("high contrast (M18 §13.5): gameplay hulls ×2 width and full opacity; environment unchanged", () => {
  const { hulls, target, applyStyle, uniforms, fixture } = setup();
  const accessibility = defaultRenderAccessibility();
  hulls.setAccessibility(accessibility);
  const npc = target("character");
  const prop = target("environment", "always");
  hulls.update(npc);
  hulls.update(prop);
  applyStyle();
  assertAlmostEquals(hulls.hullMaterialOf(npc)!.opacity.value, 0.8, 1e-9);
  assertEquals(hulls.hullMaterialOf(npc)!.widthScale.value, 1);
  accessibility.outlineScale = 2;
  accessibility.outlineOpacityFloor = 1;
  hulls.applyStyle(uniforms); // same style revision: the knobs alone rewrite the uniforms
  assertEquals(hulls.hullMaterialOf(npc)!.opacity.value, 1);
  assertEquals(hulls.hullMaterialOf(npc)!.widthScale.value, 2);
  assertAlmostEquals(hulls.hullMaterialOf(prop)!.opacity.value, 0.8, 1e-9, "environment: no floor");
  assertEquals(hulls.hullMaterialOf(prop)!.widthScale.value, 1);
  // The floor also lifts a hull that style turned off (Storybook characters).
  fixture.style.set("storybook");
  fixture.simulation.step(1);
  applyStyle();
  assertEquals(hulls.hullMaterialOf(npc)!.opacity.value, 1);
  // Values are clamped where they are read: scale 1..3, floor 0..1.
  accessibility.outlineScale = 9;
  accessibility.outlineOpacityFloor = -1;
  hulls.applyStyle(uniforms);
  assertEquals(hulls.hullMaterialOf(npc)!.widthScale.value, 3);
  assertEquals(hulls.hullMaterialOf(npc)!.opacity.value, 0, "Storybook characters, no floor");
});
