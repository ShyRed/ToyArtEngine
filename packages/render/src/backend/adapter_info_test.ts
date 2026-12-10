import { assertEquals } from "@std/assert";
import { classifyAdapter, readAdapterClass } from "./adapter_info.ts";
import { bakeSizeFor, SOFTWARE_BAKE_MAX_PX } from "./bakes/bake_budget.ts";

/** Chromium's WebGL2 renderer string on Mesa llvmpipe (the M24 §7.4 trial). */
const LLVMPIPE = "ANGLE (Mesa, llvmpipe (LLVM 17.0.6 256 bits), OpenGL 4.5)";

Deno.test("classifyAdapter: SwiftShader anywhere (case-insensitive), else gpu, else unknown", () => {
  assertEquals(
    classifyAdapter([
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
    ]),
    "swiftshader",
  );
  assertEquals(classifyAdapter(["google", "", "swiftshader"]), "swiftshader");
  assertEquals(classifyAdapter(["nvidia", "blackwell", ""]), "gpu");
  assertEquals(classifyAdapter(["", undefined, null, "  "]), "unknown");
  assertEquals(classifyAdapter([]), "unknown");
});

Deno.test("classifyAdapter: Mesa's CPU rasterizers count as software, like SwiftShader", () => {
  // The baseline key is then webgl2-swiftshader-linux, so the llvmpipe trial compares against
  // the committed SwiftShader baselines (M24 §7.4).
  assertEquals(classifyAdapter([LLVMPIPE]), "swiftshader");
  assertEquals(classifyAdapter(["mesa", "", "llvmpipe (LLVM 17.0.6, 256 bits)"]), "swiftshader");
  assertEquals(classifyAdapter(["Mesa", "", "lavapipe"]), "swiftshader");
  assertEquals(classifyAdapter(["Gallium 0.4 on softpipe"]), "swiftshader");
  assertEquals(classifyAdapter(["ANGLE (Mesa, AMD Radeon RX 7600 (radeonsi), OpenGL 4.6)"]), "gpu");
});

Deno.test("an llvmpipe renderer gets the software Texture Bake cap", () => {
  assertEquals(bakeSizeFor(1024, classifyAdapter([LLVMPIPE])), SOFTWARE_BAKE_MAX_PX);
});

Deno.test("readAdapterClass: WebGL2 reads UNMASKED_RENDERER_WEBGL", async () => {
  const gl = {
    getExtension: (name: string) =>
      name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null,
    getParameter: (parameter: number) => parameter === 0x9246 ? "ANGLE (SwiftShader)" : null,
  };
  assertEquals(await readAdapterClass({ backend: { gl } }, "webgl2"), "swiftshader");
  const masked = { getExtension: () => null, getParameter: () => null };
  assertEquals(await readAdapterClass({ backend: { gl: masked } }, "webgl2"), "unknown");
});

Deno.test("readAdapterClass: WebGPU reads the device's adapter info; errors give unknown", async () => {
  const device = { adapterInfo: { vendor: "nvidia", architecture: "", description: "" } };
  assertEquals(await readAdapterClass({ backend: { device } }, "webgpu"), "gpu");
  const throwing = {
    backend: {
      get device(): never {
        throw new Error("lost");
      },
    },
  };
  assertEquals(await readAdapterClass(throwing, "webgpu"), "unknown");
});
