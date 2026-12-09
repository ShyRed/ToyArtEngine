/**
 * Capture through the pipeline (M03 contract §11.6, U9) against a stand-in renderer whose drawing
 * buffer follows its canvas target, like three's: the pipeline renders at the capture size, the
 * debug layer only with `debug: true`, the node frame advances, the canvas target is restored, and
 * the deterministic mode warms up inside the guard exemption before snapping the Frame.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { type CaptureContext, type CapturePipeline, capturePipelinePixels } from "./capture.ts";
import { CaptureTargets } from "./capture_target.ts";
import type { RenderTarget, ThreeModule } from "./three_types.ts";

class FakeCanvasTarget {
  width: number;
  height: number;
  ratio = 1;
  constructor(element: { width: number; height: number }) {
    this.width = element.width;
    this.height = element.height;
  }
  setPixelRatio(value: number) {
    this.ratio = value;
  }
  setSize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  dispose() {}
}

function harness(backend: "webgpu" | "webgl2" = "webgpu") {
  const events: string[] = [];
  let frameId = 0;
  const canvas = new FakeCanvasTarget({ width: 640, height: 360 });
  let current = canvas;
  let bound: RenderTarget | null = null;
  let readbackFails = false;
  const three = {
    CanvasTarget: FakeCanvasTarget,
    Vector2: class {
      x = 0;
      y = 0;
    },
    RenderTarget: class {
      disposed = false;
      constructor(public width: number, public height: number) {}
      dispose() {
        this.disposed = true;
      }
    },
  } as unknown as ThreeModule;
  const renderer = {
    autoClear: true,
    _nodes: {
      nodeFrame: {
        get frameId() {
          return frameId;
        },
        update: () => {
          frameId++;
          events.push("advance");
        },
      },
      get: () => ({}),
      getForRender: () => undefined,
    },
    getCanvasTarget: () => current,
    setCanvasTarget: (target: FakeCanvasTarget) => {
      current = target;
    },
    getDrawingBufferSize: (out: { x: number; y: number }) => {
      out.x = current.width * current.ratio;
      out.y = current.height * current.ratio;
      return out;
    },
    setRenderTarget: (target: RenderTarget | null) => {
      bound = target;
    },
    readRenderTargetPixelsAsync: (
      _t: RenderTarget,
      _x: number,
      _y: number,
      w: number,
      h: number,
    ) => {
      const data = new Uint8Array(w * h * 4);
      for (let row = 0; row < h; row++) data.fill(row, row * w * 4, (row + 1) * w * 4);
      events.push("readback");
      return readbackFails ? Promise.reject(new Error("lost")) : Promise.resolve(data);
    },
  };
  const pipeline: CapturePipeline = {
    compile: () => {
      events.push(`compile@${current.width}x${current.height}`);
      return Promise.resolve();
    },
    renderTo: (target, width, height) => {
      const size = renderer.getDrawingBufferSize({ x: 0, y: 0 });
      events.push(`render ${width}x${height} passes@${size.x}x${size.y} frame=${frameId}`);
      assertEquals(target.width, width);
    },
  };
  let exemptions = 0;
  const context: CaptureContext = {
    three,
    renderer: renderer as unknown as CaptureContext["renderer"],
    backend,
    targets: new CaptureTargets(three),
    counters: {
      beginQualitySwitch: () => {
        exemptions++;
        events.push("begin");
      },
      endQualitySwitch: () => {
        exemptions--;
        events.push("end");
      },
    },
    pipeline: () => pipeline,
    waitForQualitySwitch: () => {
      events.push("waitQuality");
      return Promise.resolve();
    },
    setCapturing: (capturing) => events.push(`capturing=${capturing}`),
    holdDraws: () => {
      events.push("hold draws");
      return () => events.push("release draws");
    },
    prepareFrame: (deterministic, width, height) => {
      events.push(`prepare deterministic=${deterministic} aspect=${(width / height).toFixed(3)}`);
      return () => events.push("restoreFrame");
    },
    renderDebug: () => events.push(`debug bound=${bound !== null} autoClear=${renderer.autoClear}`),
  };
  return {
    context,
    events,
    canvas: () => current,
    original: canvas,
    exemptions: () => exemptions,
    setReadbackFails: (fails: boolean) => {
      readbackFails = fails;
    },
  };
}

Deno.test("capture: a 1280×720 capture of a 640×360 canvas renders every pass at 1280×720", async () => {
  const { context, events, canvas, original } = harness();
  const pixels = await capturePipelinePixels(context, {
    width: 1280,
    height: 720,
    debug: false,
    deterministic: false,
  });
  assertEquals([pixels.width, pixels.height, pixels.rgba.length], [1280, 720, 1280 * 720 * 4]);
  assert(events.includes("render 1280x720 passes@1280x720 frame=1"), events.join(" | "));
  assertEquals(canvas(), original, "the canvas target is restored");
  assertEquals(events.filter((event) => event.startsWith("debug")).length, 0);
  assertEquals(events.includes("advance"), true, "the node frame advances before the render");
  assertEquals(events.slice(-4), ["capturing=false", "hold draws", "readback", "release draws"]);
});

Deno.test("capture: the canvas keeps its last Frame during the readback, also when it fails", async () => {
  const { context, events, setReadbackFails } = harness("webgl2");
  setReadbackFails(true);
  const error = await assertRejects(() =>
    capturePipelinePixels(context, { width: 4, height: 2, debug: false, deterministic: true })
  );
  assert(isToyArtError(error, "TAE2005"));
  // Held after the capture's Frame work ended, released once the readback settled.
  assertEquals(events.slice(-4), ["capturing=false", "hold draws", "readback", "release draws"]);
  assertEquals(events.filter((event) => event === "hold draws").length, 1);
});

Deno.test("capture: debug: true draws the debug layer into the capture target after the pipeline", async () => {
  const { context, events } = harness();
  await capturePipelinePixels(context, {
    width: 64,
    height: 32,
    debug: true,
    deterministic: false,
  });
  const render = events.findIndex((event) => event.startsWith("render"));
  const debug = events.findIndex((event) => event.startsWith("debug"));
  assert(render >= 0 && debug > render);
  assertEquals(events[debug], "debug bound=true autoClear=false");
});

Deno.test("capture: deterministic mode compiles and warms up inside the exemption, then snaps the Frame", async () => {
  const { context, events, exemptions } = harness();
  await capturePipelinePixels(context, {
    width: 640,
    height: 360,
    debug: false,
    deterministic: true,
  });
  // The warm-up renders WARM_UP_RENDERS times (graphs settle over their first renders).
  assertEquals(events.slice(0, 13), [
    "waitQuality",
    "capturing=true",
    "begin",
    "compile@640x360",
    "advance",
    "render 640x360 passes@640x360 frame=1",
    "advance",
    "render 640x360 passes@640x360 frame=2",
    "advance",
    "render 640x360 passes@640x360 frame=3",
    "end",
    "prepare deterministic=true aspect=1.778",
    "advance",
  ]);
  assertEquals(events[13], "render 640x360 passes@640x360 frame=4");
  assertEquals(events.includes("restoreFrame"), true);
  assertEquals(exemptions(), 0);
});

Deno.test("capture: WebGL2 rows are flipped to top-row-first", async () => {
  const gl = harness("webgl2");
  const pixels = await capturePipelinePixels(gl.context, {
    width: 2,
    height: 3,
    debug: false,
    deterministic: false,
  });
  assertEquals(pixels.rgba[0], 2); // the bottom-up readback's last row is the top row
  const gpu = harness("webgpu");
  const direct = await capturePipelinePixels(gpu.context, {
    width: 2,
    height: 3,
    debug: false,
    deterministic: false,
  });
  assertEquals(direct.rgba[0], 0);
});

Deno.test("capture: an invalid size rejects with TAE2005", async () => {
  const { context } = harness();
  const error = await assertRejects(() =>
    capturePipelinePixels(context, { width: 0, height: 10, debug: false, deterministic: false })
  );
  assert(isToyArtError(error, "TAE2005"));
});

Deno.test("capture targets: cached per size", () => {
  const { context } = harness();
  const a = context.targets.get(640, 360);
  assertEquals(context.targets.get(640, 360), a);
  context.targets.get(1280, 720);
  assertEquals(context.targets.size, 2);
});
