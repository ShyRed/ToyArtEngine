import { assertEquals } from "@std/assert";
import { deriveSeed } from "@toyart/core";
import { PARTICLE_PRESET_NAMES } from "./particle_presets.ts";
import { BURST_SEED_LABEL, ParticleSeeds } from "./particle_seeds.ts";

const SEEDS = [0, 1, 7, 1234567, 0x7fffffff, 0x80000000, 0xffffffff, -1, -987654];
const PARTS = [0, 1, 59, 1_000_000, 2 ** 31, 2 ** 32 + 5, -1, -(2 ** 33)];

Deno.test("ParticleSeeds.deriveInteger equals deriveSeed(seed, n)", () => {
  const seeds = new ParticleSeeds();
  for (const seed of SEEDS) {
    for (const part of PARTS) {
      assertEquals(seeds.set(seed).deriveInteger(part).value[0], deriveSeed(seed, part));
    }
  }
});

Deno.test("ParticleSeeds.deriveString equals deriveSeed(seed, preset) for every preset", () => {
  const seeds = new ParticleSeeds();
  for (const seed of SEEDS) {
    for (const preset of PARTICLE_PRESET_NAMES) {
      assertEquals(seeds.set(seed).deriveString(preset).value[0], deriveSeed(seed, preset));
    }
  }
});

Deno.test("ParticleSeeds chains equal nested deriveSeed calls (burst and emitter seeds)", () => {
  const seeds = new ParticleSeeds();
  for (const tick of [0, 30, 123456]) {
    for (const index of [0, 1, 5]) {
      assertEquals(
        seeds.burstTick(tick, index).deriveString("confetti").value[0],
        deriveSeed(deriveSeed(tick, BURST_SEED_LABEL, index), "confetti"),
      );
    }
    assertEquals(
      seeds.set(42).deriveInteger(tick).deriveString("smoke").value[0],
      deriveSeed(deriveSeed(42, tick), "smoke"),
    );
  }
});
