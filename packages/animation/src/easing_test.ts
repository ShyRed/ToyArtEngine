import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { ease, EASE_NAMES, type EaseName, isEaseName } from "./easing.ts";

Deno.test("every curve maps 0 to exactly 0 and 1 to exactly 1", () => {
  for (const name of EASE_NAMES) {
    assertEquals(ease(name, 0), 0, `${name}(0)`);
    assertEquals(ease(name, 1), 1, `${name}(1)`);
  }
});

Deno.test("t is clamped to 0..1 (and NaN counts as 0)", () => {
  for (const name of EASE_NAMES) {
    assertEquals(ease(name, -0.5), 0, `${name}(-0.5)`);
    assertEquals(ease(name, 2), 1, `${name}(2)`);
    assertEquals(ease(name, Number.NaN), 0, `${name}(NaN)`);
  }
});

Deno.test("every curve is finite and nearly continuous at both ends", () => {
  // Penner's expo and elastic curves jump by about 2^-10 at the ends, springy is exp(-6) away
  // from 1 at t = 1, and circ curves are continuous but have a vertical tangent at an end (sqrt).
  const gap = (name: EaseName) =>
    /Expo|Elastic/.test(name)
      ? 1e-3
      : name === "springy"
      ? 3e-3
      : name.includes("Circ")
      ? 1e-4
      : 1e-6;
  for (const name of EASE_NAMES) {
    for (let i = 1; i < 1000; i++) {
      const value = ease(name, i / 1000);
      assert(Number.isFinite(value), `${name}(${i / 1000}) = ${value}`);
    }
    assertAlmostEquals(ease(name, 1e-9), 0, gap(name), `${name} near 0`);
    assertAlmostEquals(ease(name, 1 - 1e-9), 1, gap(name), `${name} near 1`);
  }
});

Deno.test("Penner reference values", () => {
  const cases: [EaseName, number, number][] = [
    ["linear", 0.25, 0.25],
    ["easeInQuad", 0.5, 0.25],
    ["easeOutQuad", 0.5, 0.75],
    ["easeInCubic", 0.5, 0.125],
    ["easeOutCubic", 0.5, 0.875],
    ["easeInQuart", 0.5, 0.0625],
    ["easeInQuint", 0.5, 0.03125],
    ["easeInSine", 0.5, 1 - Math.SQRT1_2],
    ["easeOutSine", 0.5, Math.SQRT1_2],
    ["easeInExpo", 0.5, 2 ** -5],
    ["easeOutExpo", 0.5, 1 - 2 ** -5],
    ["easeInCirc", 0.5, 1 - Math.sqrt(0.75)],
    ["easeOutBounce", 0.5, 0.765625],
    ["easeInBounce", 0.5, 0.234375],
    ["springy", 0.25, 1 - Math.exp(-1.5) * Math.cos(Math.PI)],
  ];
  for (const [name, t, expected] of cases) {
    assertAlmostEquals(ease(name, t), expected, 1e-12, `${name}(${t})`);
  }
});

Deno.test("in-out curves pass through 0.5 at the midpoint and are point-symmetric", () => {
  const inOut = EASE_NAMES.filter((name) => name.startsWith("easeInOut"));
  assertEquals(inOut.length, 10);
  for (const name of inOut) {
    assertAlmostEquals(ease(name, 0.5), 0.5, 1e-12, `${name}(0.5)`);
    for (const t of [0.1, 0.3, 0.45]) {
      assertAlmostEquals(ease(name, t) + ease(name, 1 - t), 1, 1e-9, `${name} symmetry at ${t}`);
    }
  }
});

Deno.test("in and out variants mirror each other: out(t) = 1 - in(1 - t)", () => {
  const families = ["Sine", "Quad", "Cubic", "Quart", "Quint", "Expo", "Circ", "Back", "Bounce"];
  for (const family of families) {
    const easeIn = `easeIn${family}` as EaseName;
    const easeOut = `easeOut${family}` as EaseName;
    for (const t of [0.1, 0.25, 0.5, 0.8]) {
      assertAlmostEquals(ease(easeOut, t), 1 - ease(easeIn, 1 - t), 1e-9, `${family} at ${t}`);
    }
  }
});

Deno.test("polynomial, sine, expo and circ curves are monotonic", () => {
  const monotonic = EASE_NAMES.filter((name) =>
    /^(linear|ease(In|Out|InOut)(Sine|Quad|Cubic|Quart|Quint|Expo|Circ))$/.test(name)
  );
  assertEquals(monotonic.length, 22);
  for (const name of monotonic) {
    let previous = 0;
    for (let i = 1; i <= 100; i++) {
      const value = ease(name, i / 100);
      assert(value >= previous, `${name} decreases at ${i / 100}`);
      previous = value;
    }
  }
});

Deno.test("back, elastic and springy overshoot; easeInBack dips below 0", () => {
  const max = (name: EaseName) => {
    let m = -Infinity;
    for (let i = 0; i <= 1000; i++) m = Math.max(m, ease(name, i / 1000));
    return m;
  };
  assert(max("easeOutBack") > 1.09, "easeOutBack overshoots by about 10%");
  assert(max("easeOutElastic") > 1.3, "easeOutElastic overshoots");
  assert(max("springy") > 1.2, "springy overshoots");
  assert(ease("easeInBack", 0.3) < 0, "easeInBack pulls back first");
});

Deno.test("isEaseName accepts exactly the curve names", () => {
  for (const name of EASE_NAMES) assert(isEaseName(name));
  for (const bad of ["", "easeInQuadd", "toString", "constructor", 3, undefined]) {
    assert(!isEaseName(bad), String(bad));
  }
});
