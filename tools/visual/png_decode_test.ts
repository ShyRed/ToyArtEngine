/**
 * PNG decode and encode (M03 contract §13.4, §16.0 QA-04 row): round trips for RGB and RGBA, every
 * row filter, render's `encodePng` where `OffscreenCanvas` exists, and clear errors for
 * interlaced, 16-bit, palette and corrupt files.
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import { encodePng as renderEncodePng } from "@toyart/render";
import { decodePng } from "./png_decode.ts";
import { encodePng } from "./png_encode.ts";
import { concatBytes, crc32, PNG_SIGNATURE, zlibCompress } from "./png_format.ts";
import type { RgbaImage } from "./rgba_image.ts";
import { seededRandom } from "./synthetic_images.ts";

function randomImage(width: number, height: number, opaque: boolean): RgbaImage {
  const random = seededRandom(42);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i++) {
    rgba[i] = opaque && i % 4 === 3 ? 255 : Math.floor(random() * 256);
  }
  return { width, height, rgba };
}

function uint32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = concatBytes([new TextEncoder().encode(type), data]);
  return concatBytes([
    new Uint8Array(uint32(data.length)),
    typeAndData,
    new Uint8Array(uint32(crc32(typeAndData))),
  ]);
}

function header(width: number, height: number, bitDepth: number, colorType: number, interlace = 0) {
  return new Uint8Array([
    ...uint32(width),
    ...uint32(height),
    bitDepth,
    colorType,
    0,
    0,
    interlace,
  ]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** A hand-built RGBA PNG whose rows use filters 0, 1, 2, 3, 4, 0, ... in turn. */
async function pngWithEveryFilter(image: RgbaImage): Promise<Uint8Array> {
  const stride = image.width * 4;
  const raw = new Uint8Array((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) {
    const filter = y % 5;
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const value = image.rgba[y * stride + x];
      const left = x >= 4 ? image.rgba[y * stride + x - 4] : 0;
      const up = y > 0 ? image.rgba[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? image.rgba[(y - 1) * stride + x - 4] : 0;
      const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
      raw[y * (stride + 1) + 1 + x] = (value - predictor) & 0xff;
    }
  }
  return concatBytes([
    PNG_SIGNATURE,
    chunk("IHDR", header(image.width, image.height, 8, 6)),
    chunk("IDAT", await zlibCompress(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

Deno.test("RGBA round trip through encodePng and decodePng is lossless", async () => {
  const image = randomImage(37, 23, false);
  assertEquals(await decodePng(await encodePng(image)), image);
});

Deno.test("RGB round trip keeps the colors and decodes with alpha 255", async () => {
  const image = randomImage(640, 4, true);
  const decoded = await decodePng(await encodePng(image, { colorType: "rgb" }));
  assertEquals(decoded, image);
});

Deno.test("every row filter (none, sub, up, average, paeth) decodes", async () => {
  const image = randomImage(19, 11, false);
  assertEquals(await decodePng(await pngWithEveryFilter(image)), image);
});

/** render's encodePng needs an OffscreenCanvas with a 2D context (browsers; Deno has none). */
function hasCanvas2d(): boolean {
  try {
    return typeof OffscreenCanvas === "function" &&
      new OffscreenCanvas(1, 1).getContext("2d") !== null;
  } catch {
    return false;
  }
}

Deno.test({
  name: "render's encodePng round trips (where OffscreenCanvas has a 2D context)",
  ignore: !hasCanvas2d(),
  async fn() {
    const image = randomImage(16, 9, true);
    const blob = await renderEncodePng(image);
    assertEquals(await decodePng(new Uint8Array(await blob.arrayBuffer())), image);
  },
});

async function pngWithHeader(ihdr: Uint8Array): Promise<Uint8Array> {
  return concatBytes([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", await zlibCompress(new Uint8Array(8))),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

Deno.test("interlaced, 16-bit and palette PNGs throw a clear error", async () => {
  await assertRejects(
    async () => await decodePng(await pngWithHeader(header(2, 2, 8, 6, 1))),
    Error,
    "interlaced",
  );
  await assertRejects(
    async () => await decodePng(await pngWithHeader(header(2, 2, 16, 6))),
    Error,
    "bit depth 16",
  );
  await assertRejects(
    async () => await decodePng(await pngWithHeader(header(2, 2, 8, 3))),
    Error,
    "color type 3 (indexed)",
  );
});

Deno.test("a bad signature or a corrupted chunk throws", async () => {
  await assertRejects(() => decodePng(new Uint8Array([1, 2, 3])), Error, "bad signature");
  const png = await encodePng(randomImage(4, 4, false));
  png[20] ^= 0xff; // inside IHDR
  await assertRejects(() => decodePng(png), Error, "CRC mismatch in chunk IHDR");
});
