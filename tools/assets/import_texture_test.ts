/**
 * Texture import (AST-08, M04 §11.3, §11.5): PNG color → ETC1S sRGB with mipmaps, normal/data →
 * UASTC + zstd linear, `mipmaps: false` → one level, unsupported PNG kinds are TAE7102, KTX2 is
 * copied, JPG/WebP are copied with a TAE7106 warning, and encodes are deterministic.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import {
  KHR_DF_PRIMARIES_BT709,
  KHR_DF_PRIMARIES_DISPLAYP3,
  KHR_DF_PRIMARIES_UNSPECIFIED,
  KHR_DF_TRANSFER_LINEAR,
  KHR_DF_TRANSFER_SRGB,
  read as readKtx2,
  write as writeKtx2,
} from "ktx-parse";
import { encodePng } from "../visual/png_encode.ts";
import { importTexture, resolveTextureSettings } from "./import_texture.ts";
import { checkPngSource, jpegSize, webpSize } from "./texture_rules.ts";
import { feltDotsImage } from "./toys/toy_textures.ts";

const png = () => encodePng(feltDotsImage(64));

Deno.test("color PNGs become ETC1S KTX2 with sRGB transfer and a full mip chain", async () => {
  const result = await importTexture(await png(), "dots.png", resolveTextureSettings(undefined));
  assertEquals(result.extension, ".ktx2");
  const ktx2 = readKtx2(result.bytes);
  assertEquals(ktx2.supercompressionScheme, 1);
  assertEquals(ktx2.dataFormatDescriptor[0].transferFunction, 2);
  assertEquals(ktx2.levels.length, 7);
  assertEquals(result.meta, {
    width: 64,
    height: 64,
    colorSpace: "srgb",
    mipmaps: true,
    format: "ktx2-etc1s",
  });
});

Deno.test("normal and data PNGs become linear UASTC + zstd; mipmaps can be off", async () => {
  const normal = await importTexture(await png(), "n.png", { usage: "normal", mipmaps: false });
  const ktx2 = readKtx2(normal.bytes);
  assertEquals(ktx2.supercompressionScheme, 2); // zstd
  assertEquals(ktx2.dataFormatDescriptor[0].transferFunction, 1); // linear
  assertEquals(ktx2.levels.length, 1);
  assertEquals(normal.meta.format, "ktx2-uastc");
  assertEquals(normal.meta.colorSpace, "linear");
  assertEquals(normal.meta.mipmaps, false);
});

Deno.test("texture encodes are deterministic and print nothing", async () => {
  const lines: unknown[] = [];
  const log = console.log;
  console.log = (...values: unknown[]) => lines.push(values);
  try {
    const a = await importTexture(await png(), "a.png", resolveTextureSettings(undefined));
    const b = await importTexture(await png(), "a.png", resolveTextureSettings(undefined));
    assertEquals(a.bytes, b.bytes);
  } finally {
    console.log = log;
  }
  assertEquals(lines, []);
});

Deno.test("palette, grayscale, 16-bit and interlaced PNGs are TAE7102 with a re-save fix", async () => {
  const valid = await png();
  const variants: [number, number, string][] = [[25, 3, "palette"], [25, 0, "grayscale"], [
    24,
    16,
    "16-bit",
  ], [28, 1, "interlaced"]];
  for (const [offset, value, label] of variants) {
    const broken = valid.slice();
    broken[offset] = value;
    const error = await assertRejects(
      () => importTexture(broken, "bad.png", resolveTextureSettings(undefined)),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7102"), label);
    assert(error.what.includes(label), error.what);
    assert(error.fix.includes("8-bit RGBA PNG"), error.fix);
  }
  assertEquals(checkPngSource(valid, "ok.png"), { width: 64, height: 64 });
});

Deno.test("KTX2 sources are copied with their meta", async () => {
  const ktx2 = (await importTexture(await png(), "a.png", resolveTextureSettings(undefined))).bytes;
  const copied = await importTexture(ktx2, "b.ktx2", resolveTextureSettings(undefined));
  assertEquals(copied.bytes, ktx2);
  assertEquals(copied.meta.format, "ktx2-etc1s");
  assertEquals(copied.warnings, []);
});

Deno.test("KTX2 sources whose primaries the runtime would not read as sRGB are TAE7102", async () => {
  const ktx2 = (await importTexture(await png(), "a.png", resolveTextureSettings(undefined))).bytes;
  const container = readKtx2(ktx2);
  const dfd = container.dataFormatDescriptor[0];
  assertEquals([dfd.colorPrimaries, dfd.transferFunction], [
    KHR_DF_PRIMARIES_BT709,
    KHR_DF_TRANSFER_SRGB,
  ]);
  for (const primaries of [KHR_DF_PRIMARIES_UNSPECIFIED, KHR_DF_PRIMARIES_DISPLAYP3]) {
    dfd.colorPrimaries = primaries;
    const error = await assertRejects(
      () => importTexture(writeKtx2(container), "b.ktx2", resolveTextureSettings(undefined)),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7102") && error.what.includes("primaries"), error.message);
  }
  // Unspecified primaries with a linear transfer load as NoColorSpace, which matches "linear".
  dfd.colorPrimaries = KHR_DF_PRIMARIES_UNSPECIFIED;
  dfd.transferFunction = KHR_DF_TRANSFER_LINEAR;
  const linear = await importTexture(
    writeKtx2(container),
    "c.ktx2",
    resolveTextureSettings(undefined),
  );
  assertEquals(linear.meta.colorSpace, "linear");
});

/** A minimal JPEG header: SOI + SOF0 for 64 × 32 px. */
const JPEG = new Uint8Array([
  0xff,
  0xd8,
  0xff,
  0xe0,
  0x00,
  0x04,
  0x00,
  0x00,
  0xff,
  0xc0,
  0x00,
  0x0b,
  0x08,
  0x00,
  0x20,
  0x00,
  0x40,
  0x01,
  0x01,
  0x11,
  0x00,
  0xff,
  0xd9,
]);
/** A minimal lossless WebP header for 48 × 16 px. */
function webp(): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  bytes.set([..."WEBPVP8L"].map((c) => c.charCodeAt(0)), 8);
  const bits = (48 - 1) | ((16 - 1) << 14);
  bytes.set([0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], 20);
  return bytes;
}

Deno.test("JPG and WebP are copied with a TAE7106 warning and their size", async () => {
  assertEquals(jpegSize(JPEG), { width: 64, height: 32 });
  assertEquals(webpSize(webp()), { width: 48, height: 16 });
  const jpg = await importTexture(JPEG, "photo.jpeg", resolveTextureSettings(undefined));
  assertEquals(jpg.extension, ".jpg");
  assertEquals(jpg.bytes, JPEG);
  assertEquals(jpg.meta, {
    width: 64,
    height: 32,
    colorSpace: "srgb",
    mipmaps: true, // the default: generated at runtime
    format: "jpg",
  });
  assertEquals(jpg.warnings.map((w) => w.code), ["TAE7106"]);
  assert(jpg.warnings[0].what.includes("KTX2"));
  const lossless = await importTexture(webp(), "felt.webp", { usage: "data", mipmaps: true });
  assertEquals(lossless.meta.format, "webp");
  assertEquals(lossless.meta.colorSpace, "linear");
  assertEquals(lossless.meta.mipmaps, true);
  const flat = await importTexture(JPEG, "photo.jpg", { usage: "color", mipmaps: false });
  assertEquals(flat.meta.mipmaps, false, "a sidecar's mipmaps: false is kept");
});
