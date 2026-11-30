/**
 * `deno task doctor` (DEV-21, M07 §5): checks that Deno and the .NET SDK are installed and new
 * enough, prints one line per check and exits 1 when any check fails. Failures carry their
 * TAE97xx code, the minimum version and the install URL.
 *
 * The template's `client/tools/doctor.ts` is a committed copy of this file (with `versions.ts`
 * and `toolchain_errors.ts`), so it imports only those neighbours and Deno built-ins.
 *
 * Usage: `deno run --allow-run --allow-env tools/toolchain/doctor.ts`
 *
 * @module
 */

import { ToolchainError, toolchainErrors } from "./toolchain_errors.ts";
import { compareVersions, MINIMUM_DENO_VERSION, MINIMUM_DOTNET_SDK_VERSION } from "./versions.ts";

/** One check's outcome. */
export interface DoctorCheck {
  /** "Deno" or ".NET SDK". */
  readonly name: string;
  readonly ok: boolean;
  /** The one line printed for the check (a TAE97xx message when it failed). */
  readonly line: string;
}

/** The environment the doctor inspects; tests pass fakes. */
export interface DoctorEnvironment {
  /** The running Deno's version (`Deno.version.deno`). */
  readonly denoVersion: string;
  /** Output of `dotnet --list-sdks`, or null when `dotnet` was not found or failed. */
  listDotnetSdks(): Promise<string | null>;
}

/** Runs every check; pure apart from `environment`. */
export async function runDoctor(environment: DoctorEnvironment): Promise<DoctorCheck[]> {
  return [checkDeno(environment.denoVersion), await checkDotnet(environment)];
}

/** Deno: the running version must be at least {@link MINIMUM_DENO_VERSION}. */
export function checkDeno(denoVersion: string): DoctorCheck {
  if (compareVersions(denoVersion, MINIMUM_DENO_VERSION) >= 0) {
    return {
      name: "Deno",
      ok: true,
      line: `ok   Deno ${denoVersion} (>= ${MINIMUM_DENO_VERSION})`,
    };
  }
  return failed(
    "Deno",
    toolchainErrors.denoTooOld({
      found: denoVersion,
      minimum: MINIMUM_DENO_VERSION,
    }),
  );
}

/** .NET SDK: some installed SDK must be at least {@link MINIMUM_DOTNET_SDK_VERSION}. */
export async function checkDotnet(environment: DoctorEnvironment): Promise<DoctorCheck> {
  const output = await environment.listDotnetSdks();
  const found = output === null ? [] : parseDotnetSdks(output);
  const best = found.filter((sdk) => compareVersions(sdk, MINIMUM_DOTNET_SDK_VERSION) >= 0)
    .sort(compareVersions).at(-1);
  if (best !== undefined) {
    return {
      name: ".NET SDK",
      ok: true,
      line: `ok   .NET SDK ${best} (>= ${MINIMUM_DOTNET_SDK_VERSION})`,
    };
  }
  return failed(
    ".NET SDK",
    toolchainErrors.dotnetSdkMissing({
      found,
      minimum: MINIMUM_DOTNET_SDK_VERSION,
    }),
  );
}

/** The SDK versions of `dotnet --list-sdks` output (`11.0.100 [C:\Program Files\dotnet\sdk]`). */
export function parseDotnetSdks(output: string): string[] {
  return output.split(/\r?\n/)
    .map((line) => /^\s*(\d+\.\d+\.\d+\S*)\s/.exec(`${line} `)?.[1])
    .filter((version): version is string => version !== undefined);
}

function failed(name: string, error: ToolchainError): DoctorCheck {
  return { name, ok: false, line: `FAIL ${error.message.replaceAll("\n", "\n     ")}` };
}

/** The real environment: this Deno and `dotnet --list-sdks`. */
export const SYSTEM_ENVIRONMENT: DoctorEnvironment = {
  denoVersion: Deno.version.deno,
  async listDotnetSdks(): Promise<string | null> {
    try {
      const result = await new Deno.Command("dotnet", {
        args: ["--list-sdks"],
        stdout: "piped",
        stderr: "null",
        env: { DOTNET_NOLOGO: "1" },
      }).output();
      return result.success ? new TextDecoder().decode(result.stdout) : null;
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) return null;
      throw error;
    }
  },
};

async function main(): Promise<void> {
  const checks = await runDoctor(SYSTEM_ENVIRONMENT);
  for (const check of checks) console.log(check.line);
  if (checks.some((check) => !check.ok)) Deno.exit(1);
}

if (import.meta.main) {
  await main();
}
