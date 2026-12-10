import { assertEquals } from "@std/assert";
import type { Object3D } from "../three_types.ts";
import { renderPassTagOf, tagRenderPass } from "./render_pass_tags.ts";
import { emptyRenderPassReport, RENDER_PASS_NAMES } from "../../render_passes.ts";

Deno.test("tagRenderPass stores the tag in userData and renderPassTagOf reads it", () => {
  const object = { userData: {} } as unknown as Object3D;
  assertEquals(renderPassTagOf(object), undefined);
  tagRenderPass(object, "outline");
  assertEquals(renderPassTagOf(object), "outline");
  assertEquals(object.userData.toyRenderPass, "outline");
});

Deno.test("the empty Render Pass Report has every pass at zero and no shadow maps", () => {
  const report = emptyRenderPassReport();
  assertEquals(Object.keys(report.passes), [...RENDER_PASS_NAMES]);
  for (const name of RENDER_PASS_NAMES) {
    assertEquals(report.passes[name], { drawCalls: 0, triangles: 0, materials: 0 });
  }
  assertEquals(report.shadowMaps, []);
});
