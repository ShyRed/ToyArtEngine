import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { deriveSeed, SeededRandom } from "@toyart/core";
import { dioramaPreset } from "@toyart/style";
import { encodeStyle } from "../../../style/src/vector/encode_style.ts";
import { PARTICLE_PRESET_NAMES, PARTICLE_PRESETS } from "./particle_presets.ts";
import { ParticleRandom } from "./particle_random.ts";
import {
  burstCount,
  createSpawnOrigin,
  createSpawnRecord,
  ORBIT_RADIUS,
  SPAWN_DRAWS,
  writeSpawnRecord,
} from "./particle_spawn.ts";
import { readVfxParams, type VfxParams } from "./vfx_params.ts";

/** SPAWN_DRAWS uniform draws from a generator (both SeededRandom and ParticleRandom have float()). */
function draw(random: { float(): number }): Float64Array {
  const draws = new Float64Array(SPAWN_DRAWS);
  for (let i = 0; i < SPAWN_DRAWS; i++) draws[i] = random.float();
  return draws;
}

const UNIT: VfxParams = { gravityScale: 1, sizeScale: 1, countScale: 1 };
const ORIGIN = { ...createSpawnOrigin(), x: 1, y: 2, z: 3 };
const at = (birth: number, headingRad = 0) => ({ ...ORIGIN, birth, headingRad });

Deno.test("ParticleRandom.reseed gives exactly the draws of new SeededRandom(seed)", () => {
  const reused = new ParticleRandom();
  for (const seed of [0, 1, 42, 0xffffffff, deriveSeed(7, "collectBurst")]) {
    reused.reseed(seed);
    const fresh = new SeededRandom(seed);
    for (let i = 0; i < 16; i++) assertEquals(reused.nextUint32(), fresh.nextUint32());
    for (let i = 0; i < 16; i++) assertEquals(reused.float(), fresh.float());
    for (let i = 0; i < 16; i++) assertEquals(reused.range(-2, 5), fresh.range(-2, 5));
    for (let i = 0; i < 64; i++) assertEquals(reused.int(20, 40), fresh.int(20, 40));
  }
});

Deno.test("burstCount: seeded draw from the range, scaled by countScale and the Quality multiplier", () => {
  const random = new SeededRandom(3);
  for (let i = 0; i < 50; i++) {
    const count = burstCount(PARTICLE_PRESETS.collectBurst, 0, 1, 1, random);
    assert(count >= 6 && count <= 10);
  }
  assertEquals(burstCount(PARTICLE_PRESETS.confetti, 30, 1, 0.5, random), 15);
  assertEquals(burstCount(PARTICLE_PRESETS.confetti, 30, 2, 0.75, random), 45);
  assertEquals(burstCount(PARTICLE_PRESETS.runDust, 1, 1, 0.5, random), 1, "never below 1");
  assertEquals(
    burstCount(PARTICLE_PRESETS.runDust, 1, 0, 1, random),
    0,
    "countScale 0 spawns none",
  );
});

Deno.test("spawn records: preset ranges, scaled acceleration and size, birth and life", () => {
  const random = new SeededRandom(9);
  const record = createSpawnRecord();
  const vfx: VfxParams = { gravityScale: 2, sizeScale: 1.5, countScale: 1 };
  for (const name of PARTICLE_PRESET_NAMES) {
    const preset = PARTICLE_PRESETS[name];
    for (let index = 0; index < 20; index++) {
      writeSpawnRecord(record, name, draw(random), index, 20, at(1.25, 0), vfx);
      assertEquals(record.twinkle, name === "dustMotes" ? 0.4 : name === "shaftMotes" ? 0.3 : 0);
      const speed = Math.hypot(record.vx, record.vy, record.vz);
      if (preset.direction === "none" || preset.direction === "orbit") {
        assertEquals(speed, 0, name);
      } else {
        assert(speed >= preset.speed[0] - 1e-9 && speed <= preset.speed[1] + 1e-9, name);
      }
      assertEquals(record.birth, 1.25);
      assertEquals(record.life, preset.lifeS);
      assertEquals(record.accelY, preset.accelY * 2);
      assertEquals(record.drag, preset.drag);
      assert(record.sizeStart >= preset.size[0] * 1.5 - 1e-9);
      assert(record.sizeEnd <= preset.size[1] * 1.5 + 1e-9);
      assert(record.seed >= 0 && record.seed < 1.0001);
      assert(Math.abs(record.x - ORIGIN.x) <= 0.05 && record.y === ORIGIN.y);
    }
  }
});

Deno.test("spawn records: directions per preset", () => {
  const random = new SeededRandom(5);
  const r = createSpawnRecord();
  for (let i = 0; i < 30; i++) {
    writeSpawnRecord(r, "landingPuff", draw(random), i, 30, at(0, 0), UNIT);
    assertEquals(r.vy, 0, "sideways stays horizontal");
    writeSpawnRecord(r, "smoke", draw(random), i, 30, at(0, 0), UNIT);
    assert(r.vy > 0 && Math.hypot(r.vx, r.vz) <= Math.sin((15 * Math.PI) / 180) * 1.5 + 1e-9);
    writeSpawnRecord(r, "confetti", draw(random), i, 30, at(0, 0), UNIT);
    assert(r.vy >= Math.cos((30 * Math.PI) / 180) * Math.hypot(r.vx, r.vy, r.vz) - 1e-9);
    // back: yaw 90° faces -X (facing is -Z rotated by the yaw), so the dust moves toward +X
    writeSpawnRecord(r, "runDust", draw(random), i, 30, at(0, Math.PI / 2), UNIT);
    assert(r.vx > 0, "run dust trails behind");
  }
  writeSpawnRecord(r, "hitStars", draw(random), 2, 4, at(0, 0), UNIT);
  assertEquals(r.orbitRadius, ORBIT_RADIUS);
  assertAlmostEquals(r.orbitOmega, 2 * Math.PI, 1e-12, "1 revolution per second");
  assert(r.seed >= 0.5 && r.seed < 0.55, "evenly spread around the circle");
  writeSpawnRecord(r, "jumpRing", draw(random), 0, 1, at(0, 0), UNIT);
  assertEquals([r.sizeStart, r.sizeEnd], [0.3, 1.0]);
});

Deno.test("fill() draws exactly the float() sequence of SeededRandom", () => {
  const draws = new Float64Array(SPAWN_DRAWS);
  new ParticleRandom().reseed(99).fill(draws, SPAWN_DRAWS);
  assertEquals([...draws], [...draw(new SeededRandom(99))]);
});

Deno.test("spawn records are a function of the seed (determinism per Tick)", () => {
  const first = new SeededRandom(deriveSeed(17, "confetti"));
  const second = new ParticleRandom().reseed(deriveSeed(17, "confetti"));
  const a = createSpawnRecord();
  const b = createSpawnRecord();
  for (let i = 0; i < 25; i++) {
    writeSpawnRecord(a, "confetti", draw(first), i, 25, at(3, 0), UNIT);
    writeSpawnRecord(b, "confetti", draw(second), i, 25, at(3, 0), UNIT);
    assertEquals(a, b);
  }
});

Deno.test("readVfxParams reads vfx.* from a Style Vector", () => {
  const vector = encodeStyle(dioramaPreset);
  const out = readVfxParams(vector, { gravityScale: 0, sizeScale: 0, countScale: 0 });
  assertEquals(out, {
    gravityScale: dioramaPreset.vfx.gravityScale,
    sizeScale: dioramaPreset.vfx.sizeScale,
    countScale: dioramaPreset.vfx.countScale,
  });
});
