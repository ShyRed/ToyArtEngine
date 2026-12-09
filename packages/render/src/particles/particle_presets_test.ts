import { assert, assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { particleColorSlot } from "./particle_colors.ts";
import { PARTICLE_PRESET_NAMES, PARTICLE_PRESETS } from "./particle_presets.ts";

Deno.test("presets: the §9.3 table, in table order", () => {
  assertEquals(PARTICLE_PRESET_NAMES, [
    "collectBurst",
    "landingPuff",
    "runDust",
    "jumpRing",
    "confetti",
    "smoke",
    "sparkle",
    "hitStars",
    "dustMotes",
    "shaftMotes",
  ]);
  const row = (name: keyof typeof PARTICLE_PRESETS) => {
    const p = PARTICLE_PRESETS[name];
    return [p.shape, p.count, p.size, p.speed, p.direction, p.lifeS, p.accelY, p.drag, p.material];
  };
  assertEquals(row("collectBurst"), [
    "star",
    [6, 10],
    [0.12, 0.2],
    [3, 5],
    "radial",
    0.5,
    -6,
    0,
    "toon",
  ]);
  assertEquals(row("landingPuff"), [
    "puff",
    [3, 5],
    [0.25, 0.4],
    [1, 2],
    "sideways",
    0.35,
    0,
    1.5,
    "toon",
  ]);
  assertEquals(row("runDust"), [
    "puff",
    [1, 1],
    [0.15, 0.25],
    [0.5, 0.5],
    "back",
    0.3,
    0,
    2,
    "toon",
  ]);
  assertEquals(row("jumpRing"), ["ring", [1, 1], [0.3, 1.0], [0, 0], "none", 0.25, 0, 0, "paper"]);
  assertEquals(row("confetti"), [
    "quad",
    [20, 40],
    [0.08, 0.08],
    [4, 7],
    "upCone",
    1.5,
    -4,
    2,
    "paper",
  ]);
  assertEquals(row("smoke"), ["puff", [4, 8], [0.4, 0.8], [0.5, 1.5], "up", 0.8, 0.5, 1.5, "toon"]);
  assertEquals(row("sparkle"), [
    "star",
    [1, 3],
    [0.1, 0.18],
    [0.2, 0.2],
    "radial",
    0.4,
    0,
    0,
    "emissive",
  ]);
  assertEquals(row("hitStars"), ["star", [3, 5], [0.12, 0.12], [1, 1], "orbit", 1.0, 0, 0, "toon"]);
  assertEquals(row("dustMotes"), [
    "star",
    [1, 1],
    [0.04, 0.07],
    [0.05, 0.15],
    "up",
    4.0,
    0,
    0.5,
    "emissive",
  ]);
  // M21 §6.3: motes drifting in light shafts (smaller, slower, longer-lived than dustMotes).
  assertEquals(row("shaftMotes"), [
    "star",
    [1, 1],
    [0.025, 0.045],
    [0.02, 0.06],
    "up",
    5.0,
    0,
    0.6,
    "emissive",
  ]);
  assertEquals(PARTICLE_PRESETS.collectBurst.colors, ["collectible", "cream"]);
  assertEquals(PARTICLE_PRESETS.confetti.colors, [
    "flower-1",
    "flower-2",
    "flower-3",
    "block-accent",
  ]);
  assertEquals(PARTICLE_PRESETS.hitStars.colors, ["sunflower"]);
  assert(Object.isFrozen(PARTICLE_PRESETS.confetti.colors));
});

Deno.test("colors: preset slots cycled; a missing slot falls back to vfx.palette (cycled)", () => {
  const all = () => true;
  const collect = PARTICLE_PRESETS.collectBurst;
  const palette = ["coral", "tomato", "sunflower"];
  assertEquals([0, 1, 2, 3].map((i) => particleColorSlot(collect, i, all, palette)), [
    "collectible",
    "cream",
    "collectible",
    "cream",
  ]);
  const has = (slot: string) => slot !== "flower-2";
  const confetti = PARTICLE_PRESETS.confetti;
  assertEquals([0, 1, 2, 3, 4, 5].map((i) => particleColorSlot(confetti, i, has, palette)), [
    "flower-1",
    "tomato", // index 1: flower-2 is missing -> vfx.palette[1]
    "flower-3",
    "block-accent",
    "flower-1",
    "sunflower", // index 5: flower-2 again -> vfx.palette[5 % 3]
  ]);
  const empty = { ...collect, colors: [] };
  assertEquals(particleColorSlot(empty, 4, all, palette), "tomato");
});

Deno.test("colors: confetti under Diorama uses the Diorama vfx.palette; Storybook its flowers", () => {
  const dioramaSlots = new Set(Object.keys(dioramaPreset.palette.slots));
  const storybookSlots = new Set(Object.keys(storybookPreset.palette.slots));
  const confetti = PARTICLE_PRESETS.confetti;
  for (let index = 0; index < 8; index++) {
    const diorama = particleColorSlot(
      confetti,
      index,
      (slot) => dioramaSlots.has(slot),
      dioramaPreset.vfx.palette,
    );
    assert(dioramaSlots.has(diorama), `${diorama} is a Diorama slot`);
    const storybook = particleColorSlot(
      confetti,
      index,
      (slot) => storybookSlots.has(slot),
      storybookPreset.vfx.palette,
    );
    assert(storybookSlots.has(storybook), `${storybook} is a Storybook slot`);
  }
  // Every other preset's slots exist in both shipped palettes.
  for (const name of PARTICLE_PRESET_NAMES) {
    if (name === "confetti") continue;
    for (const slot of PARTICLE_PRESETS[name].colors) {
      assert(dioramaSlots.has(slot) && storybookSlots.has(slot), `${name}: ${slot}`);
    }
  }
});
