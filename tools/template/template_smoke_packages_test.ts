/**
 * `template_smoke_packages.ts`: the feed `nuget.config`, the synced engine version check and the
 * package file filter (M17 §4.1, §12.4).
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  engineVersionProblem,
  FEED_SOURCE_NAME,
  feedNuGetConfig,
  packageFiles,
} from "./template_smoke_packages.ts";

Deno.test("feedNuGetConfig names the feed and its clear-text credentials, XML-escaped", () => {
  const config = feedNuGetConfig(
    "https://nuget.pkg.github.com/owner/index.json?a=1&b=2",
    'to"k<en',
  );
  assertStringIncludes(
    config,
    `<add key="${FEED_SOURCE_NAME}" value="https://nuget.pkg.github.com/owner/index.json?a=1&amp;b=2" />`,
  );
  assertStringIncludes(config, '<add key="ClearTextPassword" value="to&quot;k&lt;en" />');
  assertStringIncludes(config, `<${FEED_SOURCE_NAME}>`);
  assert(!config.includes("<clear />"), "the inherited sources (nuget.org) stay");
});

Deno.test("engineVersionProblem accepts the package version only", () => {
  const text = '// header\n\n/** doc */\nexport const ENGINE_VERSION = "0.1.0-preview.1";\n';
  assertEquals(engineVersionProblem(text, "0.1.0-preview.1"), null);
  assertStringIncludes(
    engineVersionProblem(text, "0.1.0") ?? "",
    "says 0.1.0-preview.1, the package version is 0.1.0",
  );
  assertStringIncludes(engineVersionProblem("", "0.1.0") ?? "", "exports no ENGINE_VERSION");
});

Deno.test("packageFiles keeps .nupkg files only, sorted", () => {
  assertEquals(
    packageFiles(["b.1.0.0.nupkg", "a.1.0.0.snupkg", "readme.txt", "a.1.0.0.nupkg"]),
    ["a.1.0.0.nupkg", "b.1.0.0.nupkg"],
  );
});
