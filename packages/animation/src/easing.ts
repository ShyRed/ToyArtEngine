/**
 * Easing curves (ANI-01).
 *
 * @module
 */

/** Every easing curve name, in documentation order. */
export const EASE_NAMES: readonly [
  "linear",
  "easeInSine",
  "easeOutSine",
  "easeInOutSine",
  "easeInQuad",
  "easeOutQuad",
  "easeInOutQuad",
  "easeInCubic",
  "easeOutCubic",
  "easeInOutCubic",
  "easeInQuart",
  "easeOutQuart",
  "easeInOutQuart",
  "easeInQuint",
  "easeOutQuint",
  "easeInOutQuint",
  "easeInExpo",
  "easeOutExpo",
  "easeInOutExpo",
  "easeInCirc",
  "easeOutCirc",
  "easeInOutCirc",
  "easeInBack",
  "easeOutBack",
  "easeInOutBack",
  "easeInElastic",
  "easeOutElastic",
  "easeInOutElastic",
  "easeInBounce",
  "easeOutBounce",
  "easeInOutBounce",
  "springy",
] = [
  "linear",
  "easeInSine",
  "easeOutSine",
  "easeInOutSine",
  "easeInQuad",
  "easeOutQuad",
  "easeInOutQuad",
  "easeInCubic",
  "easeOutCubic",
  "easeInOutCubic",
  "easeInQuart",
  "easeOutQuart",
  "easeInOutQuart",
  "easeInQuint",
  "easeOutQuint",
  "easeInOutQuint",
  "easeInExpo",
  "easeOutExpo",
  "easeInOutExpo",
  "easeInCirc",
  "easeOutCirc",
  "easeInOutCirc",
  "easeInBack",
  "easeOutBack",
  "easeInOutBack",
  "easeInElastic",
  "easeOutElastic",
  "easeInOutElastic",
  "easeInBounce",
  "easeOutBounce",
  "easeInOutBounce",
  "springy",
];

/** One easing curve name. */
export type EaseName = typeof EASE_NAMES[number];

/**
 * Penner formulas; springy(t) = 1 - exp(-6t) * cos(4 * PI * t). The last step always lands exactly on `to`.
 *
 * `t` is clamped to 0..1, and every curve returns exactly 0 at `t <= 0` and exactly 1 at `t >= 1`
 * (also the curves whose formula only approaches 1, like `easeOutExpo` and `springy`). Between the
 * ends, `back`, `elastic` and `springy` curves overshoot below 0 or above 1 on purpose.
 */
export function ease(name: EaseName, t: number): number {
  curveIO[0] = t;
  easeCurveIO(name);
  return curveIO[1];
}

/**
 * Internal: the input (`[0]`, t) and output (`[1]`, eased value) of {@link easeCurveIO}.
 *
 * Why a typed array: V8 passes doubles to and returns them from a function it does not inline as
 * freshly allocated heap numbers. With 32 curves behind one call site nothing gets inlined, so the
 * tween System (a hot path that must not allocate, invariant 5) hands `t` over and reads the result
 * through this array, and every formula lives in the one function below.
 */
export const curveIO: Float64Array = new Float64Array(2);

/** The constants of the Penner `back` curves (10% overshoot). */
const BACK = 1.70158;
const BACK_IN_OUT = BACK * 1.525;
/** Elastic periods. */
const ELASTIC = (2 * Math.PI) / 3;
const ELASTIC_IN_OUT = (2 * Math.PI) / 4.5;

/**
 * Internal: `curveIO[1] = ease(name, curveIO[0])`, allocation-free. Every formula is in this one
 * function body, so no double crosses a call boundary, and each case stores its result directly
 * (one local assigned in every case measurably made V8 box the value).
 */
export function easeCurveIO(name: EaseName): void {
  const t = curveIO[0];
  // The result at and beyond the ends (NaN counts as 0). Stored on every call, so the store has
  // type feedback before the first t of exactly 0 or 1 arrives (no late deoptimization).
  curveIO[1] = t >= 1 ? 1 : 0;
  if (!(t > 0) || t >= 1) return;
  switch (name) {
    case "linear":
      curveIO[1] = t;
      return;
    case "easeInSine":
      curveIO[1] = 1 - Math.cos((t * Math.PI) / 2);
      return;
    case "easeOutSine":
      curveIO[1] = Math.sin((t * Math.PI) / 2);
      return;
    case "easeInOutSine":
      curveIO[1] = -(Math.cos(Math.PI * t) - 1) / 2;
      return;
    case "easeInQuad":
      curveIO[1] = t * t;
      return;
    case "easeOutQuad":
      curveIO[1] = 1 - (1 - t) * (1 - t);
      return;
    case "easeInOutQuad":
      curveIO[1] = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      return;
    case "easeInCubic":
      curveIO[1] = t * t * t;
      return;
    case "easeOutCubic":
      curveIO[1] = 1 - (1 - t) ** 3;
      return;
    case "easeInOutCubic":
      curveIO[1] = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      return;
    case "easeInQuart":
      curveIO[1] = t ** 4;
      return;
    case "easeOutQuart":
      curveIO[1] = 1 - (1 - t) ** 4;
      return;
    case "easeInOutQuart":
      curveIO[1] = t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;
      return;
    case "easeInQuint":
      curveIO[1] = t ** 5;
      return;
    case "easeOutQuint":
      curveIO[1] = 1 - (1 - t) ** 5;
      return;
    case "easeInOutQuint":
      curveIO[1] = t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2;
      return;
    case "easeInExpo":
      curveIO[1] = 2 ** (10 * t - 10);
      return;
    case "easeOutExpo":
      curveIO[1] = 1 - 2 ** (-10 * t);
      return;
    case "easeInOutExpo":
      curveIO[1] = t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
      return;
    case "easeInCirc":
      curveIO[1] = 1 - Math.sqrt(1 - t * t);
      return;
    case "easeOutCirc":
      curveIO[1] = Math.sqrt(1 - (t - 1) ** 2);
      return;
    case "easeInOutCirc":
      curveIO[1] = t < 0.5
        ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2
        : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2;
      return;
    case "easeInBack":
      curveIO[1] = (BACK + 1) * t * t * t - BACK * t * t;
      return;
    case "easeOutBack":
      curveIO[1] = 1 + (BACK + 1) * (t - 1) ** 3 + BACK * (t - 1) ** 2;
      return;
    case "easeInOutBack":
      curveIO[1] = t < 0.5
        ? ((2 * t) ** 2 * ((BACK_IN_OUT + 1) * 2 * t - BACK_IN_OUT)) / 2
        : ((2 * t - 2) ** 2 * ((BACK_IN_OUT + 1) * (t * 2 - 2) + BACK_IN_OUT) + 2) / 2;
      return;
    case "easeInElastic":
      curveIO[1] = -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * ELASTIC);
      return;
    case "easeOutElastic":
      curveIO[1] = 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ELASTIC) + 1;
      return;
    case "easeInOutElastic":
      curveIO[1] = t < 0.5
        ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * ELASTIC_IN_OUT)) / 2
        : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * ELASTIC_IN_OUT)) / 2 + 1;
      return;
    case "easeInBounce":
      curveIO[1] = 1 - bounceOut(1 - t);
      return;
    case "easeOutBounce":
      curveIO[1] = bounceOut(t);
      return;
    case "easeInOutBounce":
      curveIO[1] = t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceOut(2 * t - 1)) / 2;
      return;
    case "springy":
      curveIO[1] = 1 - Math.exp(-6 * t) * Math.cos(4 * Math.PI * t);
      return;
  }
}

/** Penner's easeOutBounce for `0 <= t <= 1`. */
function bounceOut(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
  return n * (t - 2.625 / d) ** 2 + 0.984375;
}

/** The names, for the runtime check below. */
const EASE_NAME_SET: ReadonlySet<string> = new Set(EASE_NAMES);

/** True when `name` is one of {@link EASE_NAMES} (runtime check for untyped callers). */
export function isEaseName(name: unknown): name is EaseName {
  return typeof name === "string" && EASE_NAME_SET.has(name);
}
