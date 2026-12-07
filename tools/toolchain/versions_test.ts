/**
 * `compareVersions` and the one-source rule of M07 §5: the minimum versions equal the Client
 * targets, the CI workflow and `global.json`.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { compareVersions, MINIMUM_DENO_VERSION, MINIMUM_DOTNET_SDK_VERSION } from "./versions.ts";

const ROOT = new URL("../../", import.meta.url);

Deno.test("compareVersions orders major, minor and patch numerically", () => {
  assertEquals(compareVersions("2.9.5", "2.9.5"), 0);
  assert(compareVersions("2.9.5", "2.10.0") < 0);
  assert(compareVersions("2.10.0", "2.9.5") > 0);
  assert(compareVersions("11.0.100", "11.0.99") > 0);
  assert(compareVersions("10.0.300", "11.0.100") < 0);
  assertEquals(compareVersions("2.9", "2.9.0"), 0);
  assertEquals(compareVersions("v2.9.5", "2.9.5"), 0);
  assertEquals(compareVersions("2.9.5+build.7", "2.9.5"), 0);
});

Deno.test("compareVersions sorts pre-releases before the release", () => {
  assert(compareVersions("2.9.5-rc.1", "2.9.5") < 0);
  assert(compareVersions("2.9.5", "2.9.5-rc.1") > 0);
  assert(compareVersions("2.9.5-rc.1", "2.9.5-rc.2") < 0);
  assert(compareVersions("2.9.5-rc.2", "2.9.5-rc.10") < 0);
  assert(compareVersions("2.9.5-1", "2.9.5-alpha") < 0);
  assert(compareVersions("2.9.5-alpha", "2.9.5-alpha.1") < 0);
  assert(compareVersions("11.0.100-preview.7", "11.0.100") < 0);
  assert(compareVersions("2.9.6-rc.1", "2.9.5") > 0);
});

Deno.test("MINIMUM_DENO_VERSION equals ToyArtMinimumDenoVersion in the Client targets", async () => {
  const targets = await Deno.readTextFile(
    new URL("server/src/ToyArtEngine.Client/buildTransitive/ToyArtEngine.Client.targets", ROOT),
  );
  const match = /<ToyArtMinimumDenoVersion[^>]*>([^<]+)</.exec(targets);
  assertEquals(match?.[1], MINIMUM_DENO_VERSION);
});

Deno.test("the Client targets parse every platform's `deno --version` without backslashes", async () => {
  const targets = await Deno.readTextFile(
    new URL("server/src/ToyArtEngine.Client/buildTransitive/ToyArtEngine.Client.targets", ROOT),
  );
  // MSBuild on Linux and macOS turns backslashes in property-function arguments into slashes, so
  // `\d` would stop matching digits there (TAE9701 with Deno installed, seen in CI).
  const patterns = [...targets.matchAll(/Regex\]::(?:IsMatch|Replace)\('[^']*', '([^']*)'/g)]
    .map((match) => match[1]);
  assertEquals(patterns.length, 2);
  for (const pattern of patterns) assert(!pattern.includes("\\"), pattern);
  // The output lines are joined by ";" (ConsoleOutput items).
  for (
    const output of [
      "deno 2.9.5 (stable, release, x86_64-unknown-linux-gnu);v8 15.0.245.2-rusty;typescript 6.0.3",
      "deno 2.9.5 (stable, release, x86_64-pc-windows-msvc);v8 15.0.245.2-rusty;typescript 6.0.3",
      "deno 2.10.0 (stable, release, aarch64-apple-darwin)",
    ]
  ) {
    assert(new RegExp(patterns[0]).test(output), output);
    assertEquals(output.replace(new RegExp(patterns[1]), "$1"), /^deno (\S+)/.exec(output)?.[1]);
  }
});

Deno.test("MINIMUM_DENO_VERSION equals every deno-version in the CI and release workflows", async () => {
  for (const name of ["ci.yml", "release.yml"]) {
    const workflow = await Deno.readTextFile(new URL(`.github/workflows/${name}`, ROOT));
    const versions = [...workflow.matchAll(/deno-version:\s*v?(\S+)/g)].map((m) => m[1]);
    assert(versions.length > 0, `${name} sets deno-version`);
    for (const version of versions) assertEquals(version, MINIMUM_DENO_VERSION, name);
  }
});

Deno.test("MINIMUM_DENO_VERSION equals the Deno image tag of the template Dockerfile", async () => {
  // The Client targets' DEV-21 check runs inside the image build: an older Deno fails TAE9702.
  const dockerfile = await Deno.readTextFile(
    new URL("templates/content/toyart-game/Dockerfile", ROOT),
  );
  const tags = [...dockerfile.matchAll(/denoland\/deno:bin-(\S+)/g)].map((m) => m[1]);
  assert(tags.length > 0, "the template Dockerfile takes Deno from denoland/deno:bin-<version>");
  for (const tag of tags) assertEquals(tag, MINIMUM_DENO_VERSION);
});

Deno.test("MINIMUM_DOTNET_SDK_VERSION equals global.json sdk.version", async () => {
  const globalJson = JSON.parse(await Deno.readTextFile(new URL("global.json", ROOT)));
  assertEquals(globalJson.sdk.version, MINIMUM_DOTNET_SDK_VERSION);
});
