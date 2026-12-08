import { assertEquals, assertStrictEquals } from "@std/assert";
import type { TextureBakeSpec } from "@toyart/procgen";
import { MATERIAL_FAMILIES, type MaterialFamilyId } from "@toyart/style";
import type { FamilyBakeRecipes } from "../../materials/family_bakes.ts";
import { familyDetailSeed } from "../../materials/family_params.ts";
import type { ToyMaterialEntry } from "../materials/toy_materials.ts";
import type { Texture, ThreeModule } from "../three_types.ts";
import { BakeRunner } from "./bake_runner.ts";
import { neutralBakeTexture } from "./bake_textures.ts";
import { familyDefaultBake, MaterialBakes } from "./material_bakes.ts";

class FakeTexture {
  name = "";
  needsUpdate = false;
  constructor(readonly image: Uint8Array, readonly width: number) {}
  dispose() {}
}

const three = { DataTexture: FakeTexture } as unknown as ThreeModule;

function setup() {
  const runner = new BakeRunner({
    three,
    source: {
      render: (_spec, _values, sizePx) => Promise.resolve(new Uint8Array(sizePx * sizePx * 4)),
      warm() {},
      dispose() {},
    },
    cache: Promise.resolve({
      stats: { hits: 0, misses: 0, bytes: 0, failures: 0 },
      get: () => Promise.resolve(null),
      put: () => Promise.resolve(),
    }),
    backend: "webgl2",
    quality: () => ({ sizePx: 64, budgetBytes: 1 << 30 }),
    levelName: () => "",
    now: () => 0,
  });
  return { runner, bakes: new MaterialBakes(three, runner) };
}

function entry(family: MaterialFamilyId, bake: TextureBakeSpec | null = null) {
  return {
    parts: { family },
    bake,
    references: 1,
    handle: { uniforms: { bakeMap: { value: null as Texture | null } } },
  } as unknown as ToyMaterialEntry & { handle: { uniforms: { bakeMap: { value: Texture } } } };
}

function recipes(overrides: Partial<Record<MaterialFamilyId, string>>): FamilyBakeRecipes {
  const all = Object.fromEntries(MATERIAL_FAMILIES.map((family) => [family, "none"]));
  return Object.freeze({ ...all, ...overrides }) as FamilyBakeRecipes;
}

Deno.test("familyDefaultBake: the style's recipe with the family's detail seed; none is null", () => {
  const style = recipes({ wood: "grain" });
  assertEquals(familyDefaultBake(style, "wood"), {
    recipe: "grain",
    seed: familyDetailSeed("wood"),
  });
  assertEquals(familyDefaultBake(style, "clay"), null);
  assertEquals(familyDefaultBake(null, "wood"), null);
});

Deno.test("a used entry samples its family bake once it is resident; unused goes neutral", async () => {
  const { runner, bakes } = setup();
  bakes.applyStyle(recipes({ wood: "grain" }));
  const wood = entry("wood");
  bakes.attach(wood);
  assertStrictEquals(wood.handle.uniforms.bakeMap.value, neutralBakeTexture(three));
  bakes.used(wood, true);
  await runner.whenIdle();
  assertEquals((wood.handle.uniforms.bakeMap.value as unknown as FakeTexture).width, 64);
  assertEquals(runner.stats.resident, 1);
  bakes.used(wood, false);
  assertStrictEquals(wood.handle.uniforms.bakeMap.value, neutralBakeTexture(three));
  assertEquals(runner.stats.resident, 0);
});

Deno.test("a part's own bake overrides the family's; a none family stays neutral", async () => {
  const { runner, bakes } = setup();
  bakes.applyStyle(recipes({}));
  const plain = entry("clay");
  const own = entry("clay", { recipe: "lumps", seed: 4 });
  for (const e of [plain, own]) {
    bakes.attach(e);
    bakes.used(e, true);
  }
  await runner.whenIdle();
  assertStrictEquals(plain.handle.uniforms.bakeMap.value, neutralBakeTexture(three));
  assertEquals((own.handle.uniforms.bakeMap.value as unknown as FakeTexture).width, 64);
});

Deno.test("a style switch that changes a family recipe re-binds its entries", async () => {
  const { runner, bakes } = setup();
  bakes.applyStyle(recipes({ felt: "none" }));
  const felt = entry("felt");
  bakes.attach(felt);
  bakes.used(felt, true);
  await runner.whenIdle();
  assertStrictEquals(felt.handle.uniforms.bakeMap.value, neutralBakeTexture(three));
  bakes.applyStyle(recipes({ felt: "paintedStrokes" }));
  await runner.whenIdle();
  assertEquals(runner.stats.resident, 1);
  bakes.detach(felt);
  assertEquals(runner.stats.resident, 0);
  assertStrictEquals(felt.handle.uniforms.bakeMap.value, neutralBakeTexture(three));
});
