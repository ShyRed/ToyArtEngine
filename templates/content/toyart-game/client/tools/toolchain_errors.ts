/**
 * The tooling errors the doctor reports (TAE97xx). A committed copy of the engine repository's
 * `tools/toolchain/toolchain_errors.ts`; do not edit it here (an engine upgrade replaces it).
 * Relative imports and Deno built-ins only.
 *
 * @module
 */

/** Where to install Deno. */
export const DENO_INSTALL_URL = "https://docs.deno.com/runtime/getting_started/installation/";

/** Where to install the .NET SDK. */
export const DOTNET_INSTALL_URL = "https://dotnet.microsoft.com/download";

/** A tooling error: its TAE code and a message that says what to do. */
export interface ToolchainError {
  readonly code: string;
  readonly message: string;
}

/** The tooling error messages, by kind. */
export const toolchainErrors = {
  /** TAE9702: the running Deno is older than the minimum. */
  denoTooOld(found: string, minimum: string): ToolchainError {
    return {
      code: "TAE9702",
      message:
        `Deno ${found} is too old: ToyArtEngine needs Deno ${minimum} or newer. Run \`deno upgrade\` or install it from ${DENO_INSTALL_URL}.`,
    };
  },
  /** TAE9703: no .NET SDK, or none new enough. */
  dotnetSdkMissing(found: readonly string[], minimum: string): ToolchainError {
    const sdks = found.length === 0 ? "none" : found.join(", ");
    return {
      code: "TAE9703",
      message:
        `No .NET SDK ${minimum} or newer was found (found: ${sdks}). Install it from ${DOTNET_INSTALL_URL}.`,
    };
  },
};
