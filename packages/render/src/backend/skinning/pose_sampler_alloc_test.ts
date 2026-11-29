/**
 * PERF-05 allocation gate for skinning (M04 §17.6, D14): 600 Frames of the `render.snapshot` copy
 * of `animatorPose` (pose rows and morphs, 20 Entities) plus sampling and blending 6 rows into a
 * headless three.js skeleton with 3 primitives per Entity allocate nothing. Runs only under
 * `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { loadFixtureAsset } from "../models/model_test_kit.ts";
import { assetClipNames, PoseSampler } from "./pose_sampler.ts";
import { type AnimatorPoseView, PoseSnapshot } from "./pose_snapshot.ts";
import { FrameAlpha } from "./sample_args.ts";

const ENTITIES = 20;
const CLIPS = ["idle", "walk", "run", "idle", "walk", "run"];
const NO_MASKS = [null, null, null, null];
const NO_ADDITIVE = [false, false, false, false];

/** A pose row with double fields from the start (the animator's rows are a private class too). */
class Row {
  clip = "";
  time = 0.5;
  weight = 0.5;
  layer = 0;
}

/** Fractional Frame alphas (render.skinning writes `time.alpha` into a FrameAlpha holder). */
const ALPHAS = new Float64Array([0.25, 0.75]);

Deno.test({
  name: "animatorPose snapshot copies and pose sampling into 3 primitives do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const asset = await loadFixtureAsset();
    const clipNames = assetClipNames(asset);
    const clipIndexByName = new Map(clipNames.map((name, index) => [name, index] as const));
    const durations = Float64Array.from(clipNames, (name) => asset.clips.get(name)!.duration);
    const sampler = new PoseSampler();
    const entities = Array.from({ length: ENTITIES }, (_, entity) => {
      const rows = Array.from({ length: 8 }, (_, index) => {
        const row = new Row();
        row.clip = CLIPS[index % CLIPS.length];
        row.weight = index < 6 ? 1 / 6 : 0;
        row.layer = 0;
        return row;
      });
      const pose: AnimatorPoseView & { morphs: Record<string, number> } = {
        poses: rows,
        morphs: { "eyes-closed": 0.5 },
        stepFps: 0,
        holdTransform: false,
        steppedAtTick: -1,
      };
      const snapshot = new PoseSnapshot(clipIndexByName, durations, ["eyes-closed"]);
      snapshot.reset(pose);
      const slot = sampler.bind(asset.instantiate(), asset, ["eyes-closed"]);
      return { rows, pose, snapshot, slot, phase: entity / ENTITIES };
    });
    let tick = 0;
    const frame = new FrameAlpha();
    await assertNoAllocation({
      label: `${ENTITIES} animatorPose snapshots + 6-row pose sampling per Frame`,
      warmUp: 300,
      iterations: 600,
      iteration: () => {
        tick++;
        for (let index = 0; index < entities.length; index++) {
          const entity = entities[index];
          // The animator's Tick: phases advance (what render.snapshot then copies).
          for (let r = 0; r < 6; r++) {
            const row = entity.rows[r];
            row.time = ((tick * 0.0166 + entity.phase) % 0.6) * (r + 1) / 6;
          }
          entity.pose.morphs["eyes-closed"] = tick % 40 < 2 ? ALPHAS[tick % 2] : 0;
          entity.snapshot.capture(entity.pose);
          frame.alpha = ALPHAS[tick % 2];
          const count = entity.snapshot.interpolate(frame);
          sampler.apply(
            entity.slot,
            entity.snapshot.frameRows,
            count,
            entity.snapshot.frameMorphs,
            NO_MASKS,
            NO_ADDITIVE,
          );
        }
      },
    });
  },
});
