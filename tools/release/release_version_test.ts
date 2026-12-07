/**
 * `release_version.ts`: SemVer parsing of release tags, the VersionPrefix check (TAE9711), the
 * `$GITHUB_OUTPUT` lines and the command line.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import {
  githubOutputLines,
  parseReleaseVersionArguments,
  parseVersion,
  releaseVersionFromTag,
} from "./release_version.ts";

Deno.test("parseVersion accepts SemVer 2.0 versions with pre-release identifiers", () => {
  assertEquals(parseVersion("0.1.0"), {
    core: "0.1.0",
    suffix: "",
    version: "0.1.0",
    prerelease: false,
  });
  assertEquals(parseVersion("0.1.0-preview.1"), {
    core: "0.1.0",
    suffix: "preview.1",
    version: "0.1.0-preview.1",
    prerelease: true,
  });
  for (const ok of ["10.20.30", "1.0.0-rc.1", "1.0.0-0a", "1.0.0-x-y.7.z-9", "1.0.0-dryrun.42"]) {
    assertEquals(parseVersion(ok)?.version, ok);
  }
});

Deno.test("parseVersion rejects build metadata, leading zeros and malformed versions", () => {
  for (
    const bad of [
      "1.0",
      "1.0.0+build.5",
      "1.0.0-rc.1+sha",
      "01.0.0",
      "1.0.0-01",
      "1.0.0-",
      "1.0.0-a..b",
      "v1.0.0",
      "",
    ]
  ) {
    assertEquals(parseVersion(bad), null, bad);
  }
});

Deno.test("releaseVersionFromTag requires v + VersionPrefix (TAE9711)", () => {
  assertEquals(releaseVersionFromTag("v0.1.0", "0.1.0").suffix, "");
  assertEquals(releaseVersionFromTag("v0.1.0-preview.1", "0.1.0").version, "0.1.0-preview.1");
  for (const tag of ["v0.2.0", "0.1.0", "v0.1.0+build", "v0.1", "release-0.1.0"]) {
    assertThrows(() => releaseVersionFromTag(tag, "0.1.0"), Error, "TAE9711");
  }
});

Deno.test("githubOutputLines prints version, suffix and prerelease", () => {
  assertEquals(githubOutputLines(releaseVersionFromTag("v0.1.0-preview.1", "0.1.0")), [
    "version=0.1.0-preview.1",
    "suffix=preview.1",
    "prerelease=true",
  ]);
  assertEquals(githubOutputLines(releaseVersionFromTag("v0.1.0", "0.1.0")), [
    "version=0.1.0",
    "suffix=",
    "prerelease=false",
  ]);
});

Deno.test("parseReleaseVersionArguments reads --tag", () => {
  assertEquals(parseReleaseVersionArguments(["--tag", "v1.2.3"]), { tag: "v1.2.3" });
  assertEquals(parseReleaseVersionArguments(["--tag=v1.2.3"]), { tag: "v1.2.3" });
  assertThrows(() => parseReleaseVersionArguments([]), Error, "--tag needs a value");
  assertThrows(() => parseReleaseVersionArguments(["--tag"]), Error, "--tag needs a value");
  assertThrows(() => parseReleaseVersionArguments(["v1.2.3"]), Error, "unexpected argument");
});
