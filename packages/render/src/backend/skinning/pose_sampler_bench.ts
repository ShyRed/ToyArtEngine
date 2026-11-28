/**
 * PERF bench (M04 §17.5): pose sampling of the wind-up toy (6 bones, 3 primitives, 2 morph
 * targets) with 6 blended rows. Budget: ≤ 8 µs per Entity per Frame (report only).
 *
 * @module
 */

import { loadFixtureAsset } from "../models/model_test_kit.ts";
import { assetClipNames, PoseSampler } from "./pose_sampler.ts";

const asset = await loadFixtureAsset();
const names = assetClipNames(asset);
const sampler = new PoseSampler();
const slot = sampler.bind(asset.instantiate(), asset, ["eyes-closed"]);
const rows = new Float64Array(6 * 4);
const morphs = new Float64Array([0.5]);
const masks = [null, null, null, null];
const additive = [false, false, false, false];
let frame = 0;

Deno.bench("pose sampling: 6 rows into a 6-bone toy with 3 primitives (budget ≤ 8 µs)", () => {
  frame++;
  for (let row = 0; row < 6; row++) {
    const clip = row % names.length;
    rows[row * 4] = clip;
    rows[row * 4 + 1] = (frame * 0.0166 * (row + 1)) % asset.clips.get(names[clip])!.duration;
    rows[row * 4 + 2] = 1 / 6;
    rows[row * 4 + 3] = 0;
  }
  sampler.apply(slot, rows, 6, morphs, masks, additive);
});
