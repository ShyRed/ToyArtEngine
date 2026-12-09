/**
 * The post graph per Quality Preset against a recording TSL stand-in (M03 contract §8.1, REN-12,
 * REN-13): which stages exist on which preset, the MRT channels, what feeds bloom, and the stage
 * order tone map → encode → FXAA → grade → vignette → grain → floor.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { QUALITY_LEVELS, type QualityLevel } from "../../quality.ts";
import type { Scene, WebGPURenderer } from "../three_types.ts";
import { PostPipeline } from "./post_pipeline.ts";
import { createPostUniforms } from "./post_uniforms.ts";
import { depthOf, opsOf, recordedNode, recordingThree, recordOf } from "./recording_tsl.ts";

function build(level: QualityLevel, backend: "webgpu" | "webgl2" = "webgpu") {
  const recording = recordingThree();
  const renderer = {
    setRenderTarget() {},
    setPixelRatio() {},
    setSize() {},
  } as unknown as WebGPURenderer;
  const uniforms = createPostUniforms(recording.three);
  const tickTime = recording.tsl.uniform(0);
  const edgeCalls: unknown[] = [];
  const floorOutput = recording.tsl.vec4(0.25, 0.25, 0.25, 1);
  const normalOutput = recording.tsl.vec4(0, 0, 1, 1);
  const pipeline = new PostPipeline({
    three: recording.three,
    addons: recording.addons,
    renderer,
    scene: {} as Scene,
    camera: {},
    level,
    backend,
    uniforms,
    tickTime,
    floorOutput,
    normalOutput,
    edgeInk: (input) => {
      edgeCalls.push(input);
      return recording.tsl.mix(input.color, input.ink, input.weight);
    },
  });
  const output = recording.pipelines[0].outputNode;
  return { recording, pipeline, output, uniforms, edgeCalls, floorOutput, normalOutput };
}

Deno.test("post graph: one RenderPipeline per build with outputColorTransform false", () => {
  for (const level of QUALITY_LEVELS) {
    const { recording } = build(level);
    assertEquals(recording.pipelines.length, 1);
    assertEquals(recording.pipelines[0].outputColorTransform, false);
  }
});

Deno.test("post graph: low has no MRT, no AO, no bloom, no edge pass; lite DoF and FXAA", () => {
  const { recording, output, pipeline, edgeCalls } = build("low");
  const ops = opsOf(output);
  assertEquals(recording.passes[0].options, { samples: 0 });
  assertEquals(recordOf(recording.passes[0].node)?.extras.mrt, null);
  assert(!ops.has("ao") && !ops.has("bloom") && !ops.has("mrt"));
  assert(ops.has("fxaa"));
  assertEquals(edgeCalls.length, 0);
  const blurs = [...ops].filter((op) => op === "gaussianBlur");
  assertEquals(blurs.length, 1);
  assertEquals(pipeline.effects.ao, false);
  assertEquals(pipeline.effects.edgePass, false);
  assertEquals(pipeline.effects.dof, "lite");
  assertEquals(pipeline.effects.antialias, "fxaa");
  assertEquals(pipeline.effects.hullRoles, ["player", "collectible", "hazard"]);
});

Deno.test("post graph: medium/high have the MRT channels output, normal, emissive, floor and AO", () => {
  for (const level of ["medium", "high"] as const) {
    const { recording, output, pipeline } = build(level);
    const mrt = recordOf(recordOf(recording.passes[0].node)?.extras.mrt);
    if (mrt === undefined) throw new Error("expected an MRT node");
    assertEquals(Object.keys(mrt.extras.outputs as object), [
      "output",
      "normal",
      "emissive",
      "floor",
    ]);
    assertEquals(Object.keys(mrt.extras.blendModes as object), ["normal", "emissive", "floor"]);
    assertEquals(recording.passes[0].options, { samples: 4 });
    const ops = opsOf(output);
    assert(ops.has("ao") && ops.has("bloom"), level);
    assert(ops.has("texture:floor"), "AO is floored against the floor channel");
    assertEquals(pipeline.effects.ao, true);
    assertEquals(pipeline.effects.bloom, true);
    assertEquals(pipeline.effects.antialias, "msaa4");
    assert(!ops.has("fxaa"), "MSAA presets have no FXAA on WebGPU");
  }
});

Deno.test("post graph: the floor MRT channel is the toy floor output, not a constant", () => {
  for (const level of ["medium", "high"] as const) {
    const { recording, floorOutput } = build(level);
    const mrt = recordOf(recordOf(recording.passes[0].node)?.extras.mrt);
    if (mrt === undefined) throw new Error("expected an MRT node");
    assertEquals((mrt.extras.outputs as Record<string, unknown>).floor, floorOutput, level);
  }
});

Deno.test("post graph: the normal MRT channel is the given output (contact receivers)", () => {
  for (const level of ["medium", "high", "ultra"] as const) {
    const { recording, normalOutput } = build(level);
    const mrt = recordOf(recordOf(recording.passes[0].node)?.extras.mrt);
    if (mrt === undefined) throw new Error("expected an MRT node");
    assertEquals((mrt.extras.outputs as Record<string, unknown>).normal, normalOutput, level);
  }
});

Deno.test("post graph: every render-to-texture node it creates is disposed with it", () => {
  for (const backend of ["webgpu", "webgl2"] as const) {
    for (const level of QUALITY_LEVELS) {
      const recording = recordingThree();
      const disposed: string[] = [];
      const created: unknown[] = [];
      const tsl = new Proxy(recording.tsl, {
        get(target, key, receiver) {
          if (key !== "convertToTexture") return Reflect.get(target, key, receiver);
          return (node: unknown) => {
            const texture = recordedNode("rtt", [node], {
              dispose: () => disposed.push(`rtt${created.indexOf(texture)}`),
            });
            created.push(texture);
            return texture;
          };
        },
      });
      const pipeline = new PostPipeline({
        three: { ...recording.three, TSL: tsl } as typeof recording.three,
        addons: recording.addons,
        renderer: { setRenderTarget() {} } as unknown as WebGPURenderer,
        scene: {} as Scene,
        camera: {},
        level,
        backend,
        uniforms: createPostUniforms(recording.three),
        tickTime: 0,
        floorOutput: 0,
        edgeInk: (input) => input.color,
      });
      assert(created.length > 0, `${backend} ${level} converts at least once`);
      pipeline.dispose();
      assertEquals(disposed.length, created.length, `${backend} ${level}`);
    }
  }
});

Deno.test("post graph: GTAO at half resolution, fixed samples, no temporal filtering", () => {
  const { output } = build("high");
  let aoExtras: Record<string, unknown> | undefined;
  const visit = (value: unknown) => {
    const record = recordOf(value);
    if (record === undefined || aoExtras !== undefined) return;
    if (record.op === "ao") aoExtras = record.extras;
    record.args.forEach(visit);
  };
  visit(output);
  if (aoExtras === undefined) throw new Error("expected the AO node");
  assertEquals(aoExtras.resolutionScale, 0.5);
  assertEquals(aoExtras.useTemporalFiltering, false);
  assertEquals((aoExtras.samples as { value: number }).value, 16);
});

Deno.test("post graph: bloom reads the emissive MRT channel only", () => {
  const { output } = build("medium");
  let bloomInput: unknown;
  const visit = (value: unknown) => {
    const record = recordOf(value);
    if (record === undefined || bloomInput !== undefined) return;
    if (record.op === "bloom") bloomInput = record.args[0];
    record.args.forEach(visit);
  };
  visit(output);
  assertEquals(recordOf(bloomInput)?.op, "texture:emissive");
});

Deno.test("post graph: stage order tone map → encode → FXAA → grade → vignette → grain → floor", () => {
  for (const level of ["low", "medium"] as const) {
    const { output } = build(level, "webgl2");
    const floor = depthOf(output, "select");
    const grain = depthOf(output, "hash");
    const gradeStart = depthOf(output, "sRGBTransferEOTF");
    const fxaa = depthOf(output, /^(fxaa|smaa)$/); // medium on WebGL2: SMAA (M21 §7)
    const encode = depthOf(output, "renderOutput");
    const toneMap = depthOf(output, "neutralToneMapping");
    const dof = depthOf(output, "gaussianBlur");
    assertEquals(depthOf(output, "sRGBTransferOETF") <= 1, true, "the final write is sRGB-encoded");
    assert(floor > 0 && floor < grain, `${level}: floor after grain`);
    assert(grain < gradeStart, `${level}: grain after the grade`);
    assert(gradeStart < fxaa, `${level}: grade after FXAA`);
    assert(fxaa < encode, `${level}: FXAA after the encode`);
    assert(encode < toneMap, `${level}: encode after tone mapping`);
    assert(toneMap < dof, `${level}: tone mapping after DoF`);
  }
});

Deno.test("post graph: high has the edge pass (with ink and weight uniforms), medium does not", () => {
  const high = build("high");
  assertEquals(high.edgeCalls.length, 1);
  assertEquals(high.pipeline.effects.edgePass, true);
  const edge = high.edgeCalls[0] as { weight: unknown; ink: unknown };
  assertEquals(edge.weight, high.uniforms.edgeWeight);
  assertEquals(edge.ink, high.uniforms.ink);
  assertEquals(build("medium").edgeCalls.length, 0);
});

Deno.test("post graph: WebGL2 medium uses SMAA instead of MSAA (M21 §7)", () => {
  const { recording, output, pipeline } = build("medium", "webgl2");
  assertEquals(recording.passes[0].options, { samples: 0 });
  const ops = opsOf(output);
  assert(ops.has("smaa") && !ops.has("fxaa"), "SMAANode, not FXAA");
  assertEquals(pipeline.effects.antialias, "smaa");
  // SMAA sits where FXAA sat: after the encode, before the grade.
  assert(depthOf(output, "sRGBTransferEOTF") < depthOf(output, "smaa"));
  assert(depthOf(output, "smaa") < depthOf(output, "renderOutput"));
});

Deno.test("post graph: the SMAA node is disposed with its graph; MSAA and low graphs have none", () => {
  const recording = recordingThree();
  let disposed = 0;
  const addons = {
    ...recording.addons,
    smaa: (input: unknown) => {
      const node = recording.addons.smaa(input as never) as unknown as Record<string, unknown>;
      node.dispose = () => disposed++;
      return node as unknown as ReturnType<typeof recording.addons.smaa>;
    },
  };
  const pipeline = new PostPipeline({
    three: recording.three,
    addons,
    renderer: { setRenderTarget() {} } as unknown as WebGPURenderer,
    scene: {} as Scene,
    camera: {},
    level: "medium",
    backend: "webgl2",
    uniforms: createPostUniforms(recording.three),
    tickTime: 0,
    floorOutput: 0,
    edgeInk: (input) => input.color,
  });
  pipeline.dispose();
  assertEquals(disposed, 1);
  for (const level of QUALITY_LEVELS) {
    assert(!opsOf(build(level, "webgpu").output).has("smaa"), `${level} on WebGPU`);
  }
  assert(!opsOf(build("low", "webgl2").output).has("smaa"), "low keeps FXAA");
});

Deno.test("post graph: ultra builds like high with MSAA (M21 §3.2)", () => {
  const { recording, pipeline } = build("ultra");
  assertEquals(recording.passes[0].options, { samples: 4 });
  assertEquals(pipeline.effects.antialias, "msaa4");
  assertEquals(pipeline.stages.godRayResolution, 1);
  assertEquals(pipeline.stages.contactShadows, true);
});

Deno.test("post graph: no wall-clock nodes (time, deltaTime, frameId, film)", () => {
  for (const level of QUALITY_LEVELS) {
    const { recording, output } = build(level);
    for (const name of ["time", "deltaTime", "frameId", "film"]) {
      assert(!recording.tslReads.has(name), `${level} reads TSL ${name}`);
      assert(!opsOf(output).has(name));
    }
  }
});

Deno.test("post graph: render and renderTo render the same pipeline", () => {
  const { recording, pipeline } = build("low");
  pipeline.render();
  pipeline.renderTo({ width: 4, height: 4, dispose() {} }, 4, 4);
  assertEquals(recording.pipelines[0].renders, 2);
});

Deno.test("post graph: the grain seed is unsigned integer math (no float32 precision loss)", () => {
  const { output } = build("low");
  let seed: unknown;
  const visit = (value: unknown) => {
    const record = recordOf(value);
    if (record === undefined || seed !== undefined) return;
    if (record.op === "hash") seed = record.args[0];
    record.args.forEach(visit);
  };
  visit(output);
  if (seed === undefined) throw new Error("expected the grain hash");
  // seed = x.toUint() + y.toUint() · uint(4099) + frame.toUint() · uint(7919)
  const [sum, frameTerm] = recordOf(seed)?.args ?? [];
  assertEquals(recordOf(seed)?.op, "add");
  assertEquals(recordOf(frameTerm)?.op, "mul");
  assertEquals(recordOf(recordOf(frameTerm)?.args[0])?.op, "toUint", "frame converted first");
  assertEquals(recordOf(recordOf(frameTerm)?.args[1])?.op, "uint");
  const [x, rowTerm] = recordOf(sum)?.args ?? [];
  assertEquals(recordOf(x)?.op, "toUint");
  assertEquals(recordOf(recordOf(rowTerm)?.args[0])?.op, "toUint");
});
