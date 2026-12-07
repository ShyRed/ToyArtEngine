/**
 * The calibration bench of `deno task bench:check` (QA-08, PERF-11; M18 §15.1, ADR 0117): a fixed
 * pure-TypeScript workload of about 5 ms (typed-array float math, a 10,000-element sort and a Map
 * fill). Every bench's Calibrated Ratio is its mean divided by this bench's mean of the same run,
 * so a slower or faster CI runner moves both and the ratio stays comparable to its baseline.
 *
 * Never change the workload without re-accepting every benchmark baseline (`bench:accept`).
 *
 * @module
 */

/** The bench name; its id is `tools/perf/calibration_bench.ts#calibration`. */
export const CALIBRATION_BENCH_NAME = "calibration";

/** Elements of the float and sort arrays. */
const SIZE = 10_000;

const floats = new Float64Array(SIZE);
const sortSource = new Float64Array(SIZE);
const sortTarget = new Float64Array(SIZE);
// A fixed sequence (no Math.random): every run sorts the same numbers.
for (let i = 0; i < SIZE; i++) sortSource[i] = ((i * 7919) % SIZE) / SIZE;

/** One run of the workload; returns a checksum so nothing is optimised away. */
export function calibrationWorkload(): number {
  let sum = 0;
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < SIZE; i++) {
      const x = (i + pass) * 0.001;
      floats[i] = Math.sin(x) * Math.cos(x * 0.5) + Math.sqrt(x + 1);
      sum += floats[i];
    }
  }
  for (let round = 0; round < 4; round++) {
    sortTarget.set(sortSource);
    sortTarget[round] = round; // a different array each round, so the sort cannot be skipped
    sortTarget.sort();
    sum += sortTarget[SIZE >> 1];
  }
  const map = new Map<number, number>();
  for (let i = 0; i < SIZE * 2; i++) map.set(i, i * 0.5);
  return sum + map.size;
}

Deno.bench(CALIBRATION_BENCH_NAME, () => {
  calibrationWorkload();
});
