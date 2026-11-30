/**
 * `deno task doctor` (DEV-21): checks that Deno and the .NET SDK are installed and new enough,
 * prints one line per check and exits 1 if any fails. Run it before the first `dotnet build`.
 *
 * A committed copy of the engine repository's `tools/toolchain/doctor.ts`; do not edit it here (an
 * engine upgrade replaces it). Relative imports and Deno built-ins only.
 *
 * @module
 */

import { type ToolchainError, toolchainErrors } from "./toolchain_errors.ts";
import { compareVersions, MINIMUM_DENO_VERSION, MINIMUM_DOTNET_SDK_VERSION } from "./versions.ts";

/** The outcome of one check: what was found, or the error. */
interface CheckResult {
  readonly name: string;
  readonly found: string;
  readonly error?: ToolchainError;
}

/** Deno: the running version against the minimum. */
function checkDeno(): CheckResult {
  const found = Deno.version.deno;
  return compareVersions(found, MINIMUM_DENO_VERSION) >= 0
    ? { name: "Deno", found }
    : { name: "Deno", found, error: toolchainErrors.denoTooOld(found, MINIMUM_DENO_VERSION) };
}

/** .NET SDK: `dotnet --list-sdks`, at least one SDK at or above the minimum. */
async function checkDotnet(): Promise<CheckResult> {
  let sdks: string[] = [];
  try {
    const output = await new Deno.Command("dotnet", { args: ["--list-sdks"], stderr: "null" })
      .output();
    if (output.success) {
      sdks = new TextDecoder().decode(output.stdout).split("\n")
        .map((line) => line.trim().split(" ")[0])
        .filter((version) => version !== "");
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  const newest = sdks.filter((sdk) => compareVersions(sdk, MINIMUM_DOTNET_SDK_VERSION) >= 0);
  return newest.length > 0 ? { name: ".NET SDK", found: newest.join(", ") } : {
    name: ".NET SDK",
    found: sdks.join(", ") || "none",
    error: toolchainErrors.dotnetSdkMissing(sdks, MINIMUM_DOTNET_SDK_VERSION),
  };
}

const results = [checkDeno(), await checkDotnet()];
for (const result of results) {
  console.log(
    result.error === undefined
      ? `ok    ${result.name} ${result.found}`
      : `fail  ${result.name}: ${result.error.code} ${result.error.message}`,
  );
}
if (results.some((result) => result.error !== undefined)) Deno.exit(1);
