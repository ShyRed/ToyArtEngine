/**
 * Screen-space edge ink (REN-09, M03 contract §7.2) against the recording TSL stand-in: the stage
 * compares the center against four neighbours of the MRT normal and the view Z, and inks with the
 * post pipeline's shared `ink` and `edgeWeight` uniforms (style writes only their values).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createPostUniforms } from "../post/post_uniforms.ts";
import { recordingThree, recordOf } from "../post/recording_tsl.ts";
import type { PostNode } from "../three_types_post.ts";
import { createEdgeInkStage } from "./edge_pass.ts";

function build() {
  const recording = recordingThree();
  const uniforms = createPostUniforms(recording.three);
  const tsl = recording.tsl;
  const normal = tsl.vec3(0, 0, 1);
  const viewZ = tsl.float(-5);
  const color = tsl.vec4(1, 1, 1, 1);
  const output = createEdgeInkStage(tsl)({
    color,
    normal,
    viewZ,
    weight: uniforms.edgeWeight,
    ink: uniforms.ink,
  });
  return { output, normal, viewZ, color, uniforms };
}

/** Every recorded node reachable from `root` whose op is `op`. */
function nodesWithOp(root: unknown, op: string): unknown[] {
  const found: unknown[] = [];
  const stack = [root];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const value = stack.pop();
    const record = recordOf(value);
    if (record === undefined || seen.has(record)) continue;
    seen.add(record);
    if (record.op === op) found.push(value);
    stack.push(...record.args, ...Object.values(record.extras));
  }
  return found;
}

Deno.test("the edge pass resamples normal and view Z at four neighbours each", () => {
  const { output, normal, viewZ } = build();
  const resampled = nodesWithOp(output, "context").map((node) => {
    const isolated = recordOf(node)?.args[0];
    return recordOf(isolated)?.args[0];
  });
  assertEquals(resampled.filter((node) => node === normal).length, 4);
  assertEquals(resampled.filter((node) => node === viewZ).length, 4);
});

Deno.test("the edge pass offsets the default UV and forces the UV context", () => {
  const { output } = build();
  const contexts = nodesWithOp(output, "context");
  for (const node of contexts) {
    const values = recordOf(node)?.args[1] as {
      getUV: (texture: { uvNode: PostNode | null }) => PostNode;
      forceUVContext: boolean;
    };
    assertEquals(values.forceUVContext, true);
    const uv = recordOf(values.getUV({ uvNode: null }));
    assertEquals(uv?.op, "add");
    assertEquals(recordOf(uv?.args[0])?.op, "uv");
  }
});

Deno.test("the edge pass inks with the shared ink and edgeWeight uniforms", () => {
  const { output, uniforms, color } = build();
  const mixes = nodesWithOp(output, "mix");
  assertEquals(mixes.length, 1);
  const [base, ink, amount] = recordOf(mixes[0])?.args ?? [];
  assertEquals(recordOf(base)?.args[0], color);
  assertEquals(ink, uniforms.ink);
  assert(recordOf(amount)?.args.includes(uniforms.edgeWeight), "edge · weight");
});
