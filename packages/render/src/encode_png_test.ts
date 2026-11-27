import { assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { encodePng } from "./encode_png.ts";

const twoByOne = { width: 2, height: 1, rgba: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) };

async function assertCaptureFailed(promise: Promise<unknown>, reasonPart: string) {
  const error = await assertRejects(() => promise);
  assertEquals(isToyArtError(error, "TAE2005"), true);
  assertEquals((error as Error).message.includes(reasonPart), true, (error as Error).message);
}

Deno.test("encodePng: a byte count that does not match the size rejects with TAE2005", async () => {
  await assertCaptureFailed(
    encodePng({ width: 2, height: 2, rgba: new Uint8Array(4) }),
    "expected 16 RGBA bytes",
  );
});

Deno.test("encodePng: an empty or fractional size rejects with TAE2005", async () => {
  await assertCaptureFailed(encodePng({ width: 0, height: 1, rgba: new Uint8Array(0) }), "size");
  await assertCaptureFailed(encodePng({ width: 1.5, height: 1, rgba: new Uint8Array(6) }), "size");
});

Deno.test("encodePng: without OffscreenCanvas (Deno, headless) it rejects with TAE2005", async () => {
  if (typeof OffscreenCanvas === "function") return; // Only meaningful where it is missing.
  await assertCaptureFailed(encodePng(twoByOne), "OffscreenCanvas");
});

Deno.test("encodePng: draws the pixels into an OffscreenCanvas and asks for a PNG", async () => {
  const calls: string[] = [];
  const globals = globalThis as Record<string, unknown>;
  const saved = { OffscreenCanvas: globals.OffscreenCanvas, ImageData: globals.ImageData };
  class FakeImageData {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  }
  class FakeOffscreenCanvas {
    constructor(readonly width: number, readonly height: number) {
      calls.push(`canvas ${width}x${height}`);
    }
    getContext(kind: string) {
      calls.push(`context ${kind}`);
      return {
        putImageData(image: FakeImageData, x: number, y: number) {
          calls.push(`put ${image.width}x${image.height} [${[...image.data]}] at ${x},${y}`);
        },
      };
    }
    convertToBlob(options: { type: string }) {
      calls.push(`blob ${options.type}`);
      return Promise.resolve(new Blob(["png"], { type: options.type }));
    }
  }
  globals.OffscreenCanvas = FakeOffscreenCanvas;
  globals.ImageData = FakeImageData;
  try {
    const blob = await encodePng(twoByOne);
    assertEquals(blob.type, "image/png");
    assertEquals(calls, [
      "canvas 2x1",
      "context 2d",
      "put 2x1 [255,0,0,255,0,0,255,255] at 0,0",
      "blob image/png",
    ]);
  } finally {
    globals.OffscreenCanvas = saved.OffscreenCanvas;
    globals.ImageData = saved.ImageData;
  }
});

Deno.test("encodePng: an encoder failure becomes TAE2005 with the reason", async () => {
  const globals = globalThis as Record<string, unknown>;
  const saved = { OffscreenCanvas: globals.OffscreenCanvas, ImageData: globals.ImageData };
  globals.ImageData = class {};
  globals.OffscreenCanvas = class {
    getContext() {
      return null;
    }
  };
  try {
    await assertCaptureFailed(encodePng(twoByOne), "no 2D context");
  } finally {
    globals.OffscreenCanvas = saved.OffscreenCanvas;
    globals.ImageData = saved.ImageData;
  }
});
