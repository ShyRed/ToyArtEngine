import { assertEquals } from "@std/assert";
import { ToyFigureFace } from "./face_expression.ts";
import { retargetClip, TOY_FIGURE_CLIPS, type ToyClipData } from "./toy_figure_clips.ts";
import { TOY_FIGURE_GRAPH_ID } from "./toy_figure_graph.ts";

Deno.test("the Toy Figure clip set has the eleven contract clips", () => {
  assertEquals(Object.keys(TOY_FIGURE_CLIPS), [
    "idle",
    "walk",
    "run",
    "jump",
    "fall",
    "land",
    "hurt",
    "victory",
    "interact",
    "carry",
    "talk",
  ]);
  for (const clip of Object.values(TOY_FIGURE_CLIPS)) assertEquals(clip.durationS > 0, true);
  assertEquals(TOY_FIGURE_GRAPH_ID, "anim.toy-figure");
});

Deno.test("retargetClip copies rotations and scales the hips height ratio", () => {
  const clip: ToyClipData = {
    durationS: 1,
    loop: true,
    rotations: { head: { times: [0, 1], values: [0, 0, 0, 1, 0, 0.1, 0, 0.995] } },
    hipsHeight: { times: [0, 0.5], values: [1, 0.9] },
  };
  const retargeted = retargetClip(clip, 0.5);
  assertEquals(retargeted.tracks.length, 2);
  const [head, hips] = retargeted.tracks;
  assertEquals([head.bone, head.property, head.values.length], ["head", "quaternion", 8]);
  assertEquals([hips.bone, hips.property], ["hips", "position"]);
  assertEquals([...hips.values].map((v) => Math.round(v * 1000) / 1000), [0, 0.5, 0, 0, 0.45, 0]);
});

Deno.test("toyFigureFace starts neutral", () => {
  assertEquals(ToyFigureFace.name, "toyFigureFace");
  assertEquals(ToyFigureFace.fields.expression.default, "neutral");
});
