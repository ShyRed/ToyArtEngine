import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { animatorSimulation } from "../animator/animator_test_support.ts";
import {
  graphLibraryOf,
  registerBuiltInAnimation,
  reserveBuiltInAnimation,
} from "../animator/graph_library.ts";
import { ToyFigureFace } from "./face_expression.ts";
import { ANIMATED_BONES, quaternionFromDegrees } from "./toy_figure_clip_keys.ts";
import { TOY_FIGURE_CLIP_DURATIONS } from "./toy_figure_clip_durations.ts";
import { retargetClip, TOY_FIGURE_CLIPS, type ToyClipData } from "./toy_figure_clips.ts";
import { TOY_FIGURE_GRAPH_ID } from "./toy_figure_graph.ts";
import { TOY_FIGURE_GRAPH, toyFigureMeshMeta } from "./toy_figure_graph_document.ts";
import { TOY_FIGURE_MESH_ID, TOY_FIGURE_RIG_BONES } from "./toy_figure_rig.ts";

Deno.test("TOY_FIGURE_CLIP_DURATIONS repeats every clip's length, in clip order", () => {
  const fromClips = Object.fromEntries(
    Object.entries(TOY_FIGURE_CLIPS).map(([name, clip]) => [name, clip.durationS]),
  );
  assertEquals(Object.keys(TOY_FIGURE_CLIP_DURATIONS), Object.keys(TOY_FIGURE_CLIPS));
  assertEquals({ ...TOY_FIGURE_CLIP_DURATIONS }, fromClips);
});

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

Deno.test("every clip keys every animated Toy Rig bone with unit quaternions", () => {
  for (const [name, clip] of Object.entries(TOY_FIGURE_CLIPS)) {
    assertEquals(Object.keys(clip.rotations).sort(), [...ANIMATED_BONES].sort(), name);
    for (const bone of Object.keys(clip.rotations)) assert(TOY_FIGURE_RIG_BONES.includes(bone));
    for (const [bone, track] of Object.entries(clip.rotations)) {
      assertEquals(track.values.length, track.times.length * 4, `${name}.${bone}`);
      assertEquals(track.times.at(-1), clip.durationS);
      for (let k = 0; k < track.times.length; k++) {
        const [x, y, z, w] = track.values.slice(k * 4, k * 4 + 4);
        assertAlmostEquals(Math.hypot(x, y, z, w), 1, 1e-4);
      }
      if (clip.loop) {
        assertEquals(track.values.slice(0, 4), track.values.slice(-4), `${name}.${bone} loops`);
      }
    }
  }
});

Deno.test("the clips move: walk swings the legs in opposition, idle stays gentle", () => {
  const walk = TOY_FIGURE_CLIPS.walk.rotations;
  const keys = walk["upperLeg-l"].times.length;
  const quarter = Math.round((keys - 1) / 4) * 4;
  assert(
    Math.sign(walk["upperLeg-l"].values[quarter]) !== Math.sign(walk["upperLeg-r"].values[quarter]),
  );
  for (const track of Object.values(TOY_FIGURE_CLIPS.idle.rotations)) {
    for (let k = 0; k < track.values.length; k += 4) assert(track.values[k + 3] > 0.98);
  }
});

Deno.test("quaternionFromDegrees applies X, then Y, then Z", () => {
  assertEquals(quaternionFromDegrees(0, 0, 0), [0, 0, 0, 1]);
  const [x, , , w] = quaternionFromDegrees(90, 0, 0);
  assertAlmostEquals(x, Math.SQRT1_2, 1e-5);
  assertAlmostEquals(w, Math.SQRT1_2, 1e-5);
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

Deno.test("every shared clip retargets onto a humanoid and a critter", () => {
  for (const hipsHeight of [0.52, 0.28]) {
    for (const clip of Object.values(TOY_FIGURE_CLIPS)) {
      const retargeted = retargetClip(clip, hipsHeight);
      assertEquals(retargeted.tracks.length, ANIMATED_BONES.length + 1);
      const hips = retargeted.tracks.at(-1)!;
      assertEquals(hips.property, "position");
      for (let k = 1; k < hips.values.length; k += 3) {
        assert(hips.values[k] > hipsHeight * 0.6 && hips.values[k] < hipsHeight * 1.4);
      }
    }
  }
});

Deno.test("retargetClip throws TAE5013 for a bone the Toy Rig does not have", () => {
  const clip: ToyClipData = {
    durationS: 1,
    loop: false,
    rotations: { tail: { times: [0], values: [0, 0, 0, 1] } },
    hipsHeight: { times: [0], values: [1] },
  };
  const error = assertThrows(() => retargetClip(clip, 0.5));
  assert(isToyArtError(error, "TAE5013"));
  assert(error.message.includes('"tail"'));
});

Deno.test("anim.toy-figure compiles against the built-in mesh meta mesh.toy-figure", () => {
  const meta = toyFigureMeshMeta();
  assertEquals(meta.bones, [...TOY_FIGURE_RIG_BONES]);
  assertEquals(Object.keys(meta.clips), Object.keys(TOY_FIGURE_CLIPS));
  assertEquals(TOY_FIGURE_GRAPH.model, TOY_FIGURE_MESH_ID);
  const { sim } = animatorSimulation({ graphs: [] });
  try {
    const library = graphLibraryOf(sim.world);
    assertEquals(library.compiled(TOY_FIGURE_GRAPH_ID), undefined);
    registerBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH], { [TOY_FIGURE_MESH_ID]: meta });
    const compiled = library.compiled(TOY_FIGURE_GRAPH_ID);
    assert(compiled !== undefined, library.failureCause(TOY_FIGURE_GRAPH_ID));
    assertEquals(library.status(TOY_FIGURE_GRAPH_ID), "ready");
    assertEquals(compiled.layers.length, 3);
  } finally {
    sim.dispose();
  }
});

Deno.test("a reserved anim.toy-figure waits without an Asset lookup until it registers", () => {
  const { sim, assets } = animatorSimulation({ graphs: [] });
  try {
    reserveBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH_ID]);
    const library = graphLibraryOf(sim.world);
    const figure = sim.world.spawn({ animator: { graph: TOY_FIGURE_GRAPH_ID } });
    sim.step(3);
    assertEquals(library.status(TOY_FIGURE_GRAPH_ID), "loading");
    assertEquals(library.error(TOY_FIGURE_GRAPH_ID), undefined);
    assertEquals(assets.handles.has(TOY_FIGURE_GRAPH_ID), false, "no Asset was acquired");
    registerBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH], {
      [TOY_FIGURE_MESH_ID]: toyFigureMeshMeta(),
    });
    sim.step(2);
    assertEquals(library.status(TOY_FIGURE_GRAPH_ID), "ready");
    const pose = sim.world.get(figure.id)!.animatorPose!;
    assert(pose.poses.some((row) => row.clip === "idle" && row.weight > 0), "the animator bound");
  } finally {
    sim.dispose();
  }
});

Deno.test("an animator on anim.toy-figure walks and jumps", () => {
  const { sim } = animatorSimulation({ graphs: [] });
  try {
    registerBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH], {
      [TOY_FIGURE_MESH_ID]: toyFigureMeshMeta(),
    });
    const figure = sim.world.spawn({ animator: { graph: TOY_FIGURE_GRAPH_ID } });
    sim.step(2);
    const pose = sim.world.get(figure.id)!.animatorPose!;
    pose.params.speed = 1.5;
    sim.step(30);
    assert(pose.poses.some((row) => row.clip === "walk" && row.weight > 0.5));
    pose.params.grounded = 0;
    pose.params.verticalSpeed = 3;
    sim.step(10);
    assertEquals(pose.layers[0].state, "jump");
  } finally {
    sim.dispose();
  }
});

Deno.test("toyFigureFace starts neutral", () => {
  assertEquals(ToyFigureFace.name, "toyFigureFace");
  assertEquals(ToyFigureFace.fields.expression.default, "neutral");
});
