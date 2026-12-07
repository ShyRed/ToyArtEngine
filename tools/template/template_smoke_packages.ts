/**
 * Pure helpers of `template:smoke` for where the engine packages come from (M17 §4.1, §12.4):
 * the temporary `nuget.config` that gives a remote feed its token, and the check that Client Sync
 * copied an `engine_version.g.ts` carrying the package version. Tested in
 * `template_smoke_packages_test.ts`.
 *
 * @module
 */

/** The environment variable with the password (token) of a `--feed` that needs one. */
export const FEED_TOKEN_VARIABLE = "TOYART_FEED_TOKEN";

/**
 * The name of the feed in the temporary `nuget.config`: the same name the template's own
 * `nuget.config` gives the engine source, so NuGet finds the credentials by name or by URL.
 */
export const FEED_SOURCE_NAME = "toyart-local";

/** Where Client Sync puts the engine version module, relative to the Game's `client/`. */
export const SYNCED_ENGINE_VERSION_PATH = ".toyart/engine/engine/src/engine_version.g.ts";

function escapeXml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

/**
 * The `nuget.config` written into the smoke test's temp folder for `--feed <url>` with a token:
 * the feed (besides the inherited sources) and its credentials in clear text, the equivalent of
 * `dotnet nuget add source <url> --username toyart --password <token>
 * --store-password-in-clear-text`. It lives and dies with the temp folder; the Game folder below
 * it inherits it.
 */
export function feedNuGetConfig(url: string, token: string): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<configuration>",
    "  <packageSources>",
    `    <add key="${FEED_SOURCE_NAME}" value="${escapeXml(url)}" />`,
    "  </packageSources>",
    "  <packageSourceCredentials>",
    `    <${FEED_SOURCE_NAME}>`,
    '      <add key="Username" value="toyart" />',
    `      <add key="ClearTextPassword" value="${escapeXml(token)}" />`,
    `    </${FEED_SOURCE_NAME}>`,
    "  </packageSourceCredentials>",
    "</configuration>",
    "",
  ].join("\n");
}

/**
 * Null when the synced `engine_version.g.ts` text exports `ENGINE_VERSION` equal to the package
 * version (the Client package replaces the source's VersionPrefix at pack time), else a problem.
 */
export function engineVersionProblem(text: string, packageVersion: string): string | null {
  const match = /export const ENGINE_VERSION = "([^"]*)";/.exec(text);
  if (match === null) return `${SYNCED_ENGINE_VERSION_PATH} exports no ENGINE_VERSION`;
  if (match[1] !== packageVersion) {
    return `${SYNCED_ENGINE_VERSION_PATH} says ${
      match[1]
    }, the package version is ${packageVersion}`;
  }
  return null;
}

/** The `.nupkg` files among `fileNames` (symbol packages excluded), sorted. */
export function packageFiles(fileNames: readonly string[]): string[] {
  return fileNames.filter((name) => name.endsWith(".nupkg")).sort();
}
