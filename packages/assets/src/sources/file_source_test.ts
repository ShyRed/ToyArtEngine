/**
 * Asset sources (M04 §10.4, §3.3 R6, D8): the Deno file source reads under its root only, and both
 * sources reject a `file` that fails the manifest file pattern (TAE7011) before touching anything.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { httpAssetSource } from "./asset_source.ts";
import { fileAssetSource } from "./file_source.ts";

/** A temp content root with `levels/a.level.json`, plus a secret file next to it. */
async function tempRoot(): Promise<{ root: string; cleanup: () => Promise<void> }> {
  const parent = await Deno.makeTempDir({ prefix: "toyart-file-source-" });
  await Deno.mkdir(`${parent}/content/levels`, { recursive: true });
  await Deno.writeTextFile(`${parent}/content/levels/a.level.json`, '{"a":1}');
  await Deno.writeTextFile(`${parent}/secret.json`, "secret");
  return {
    root: `${parent}/content`,
    cleanup: () => Deno.remove(parent, { recursive: true }),
  };
}

/** The file: URL of a directory path (trailing slash added by the source). */
function dirUrl(path: string): URL {
  const posix = path.replaceAll("\\", "/");
  return new URL(`file://${posix.startsWith("/") ? "" : "/"}${posix}`);
}

Deno.test("fileAssetSource reads files under its root (string or URL root, with or without slash)", async () => {
  const { root, cleanup } = await tempRoot();
  try {
    for (const rootUrl of [dirUrl(root), dirUrl(root).href, `${dirUrl(root).href}/`]) {
      const source = fileAssetSource(rootUrl);
      const bytes = await source.fetch("levels/a.level.json");
      assertEquals(new TextDecoder().decode(bytes), '{"a":1}');
      assert(source.description.startsWith("file "));
    }
  } finally {
    await cleanup();
  }
});

Deno.test("fileAssetSource rejects paths outside the pattern with TAE7011 and missing files with TAE7003", async () => {
  const { root, cleanup } = await tempRoot();
  try {
    const source = fileAssetSource(dirUrl(root));
    for (
      const file of [
        "../secret.json",
        "/etc/passwd",
        "levels/../../secret.json",
        "file:///x",
        "A.json",
      ]
    ) {
      const error = await assertRejects(() => source.fetch(file)) as ToyArtError;
      assert(isToyArtError(error, "TAE7011"), `${file}: ${error.message}`);
    }
    const missing = await assertRejects(() => source.fetch("levels/b.level.json")) as ToyArtError;
    assert(isToyArtError(missing, "TAE7003"));
    assertEquals(missing.details.file, "levels/b.level.json");
  } finally {
    await cleanup();
  }
});

Deno.test("httpAssetSource rejects a file outside the pattern before any request (TAE7011)", async () => {
  const source = httpAssetSource("http://127.0.0.1:9/content");
  assertEquals(source.description, "http http://127.0.0.1:9/content/");
  for (const file of ["../x.json", "//evil.example/x", "https://evil.example/x"]) {
    assert(isToyArtError(await assertRejects(() => source.fetch(file)), "TAE7011"), file);
  }
});
