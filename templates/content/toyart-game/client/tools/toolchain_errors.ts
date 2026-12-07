/**
 * Error catalog of the tooling range TAE97xx (M07 §8): prerequisites, Client Sync, the Game
 * build and `deno task dev --clients` (TAE9708, M09 §12). The MSBuild targets raise TAE9701, TAE9704, TAE9706 and TAE9707 themselves (with the
 * same titles); the Deno tools raise the rest through the factories below.
 *
 * Shipped in the `ToyArtEngine.Client` package under `tools/` and copied into the template's
 * `client/tools/`, so it imports nothing: `defineErrors` here mirrors `@toyart/core`'s
 * (`<code> <title>: <what>` / `Why:` / `Fix:` / `Docs:` lines) without depending on it.
 *
 * @module
 */

/** Where Deno's install instructions live (TAE9701, TAE9702). */
export const DENO_INSTALL_URL = "https://docs.deno.com/runtime/getting_started/installation/";

/** Where the .NET SDK downloads live (TAE9703). */
export const DOTNET_INSTALL_URL = "https://dotnet.microsoft.com/download";

/** One catalog entry. `P` is the parameter object every text function receives. */
export interface ToolchainErrorTemplate<P> {
  /** `TAE97nn`. */
  readonly code: `TAE${number}`;
  readonly title: string;
  /** Tooling errors always stop the tool. */
  readonly level: "error";
  what(params: P): string;
  why(params: P): string;
  fix(params: P): string;
}

/** A tooling error; `message` has the engine's four-line shape (docs/errors.md). */
export class ToolchainError extends Error {
  /** `TAE97nn`. */
  readonly code: `TAE${number}`;
  readonly title: string;
  /** `docs/errors.md#tae97nn`. */
  readonly docs: string;

  constructor(
    template: ToolchainErrorTemplate<never>,
    text: { what: string; why: string; fix: string },
    cause?: unknown,
  ) {
    const docs = `docs/errors.md#${template.code.toLowerCase()}`;
    super(
      `${template.code} ${template.title}: ${text.what}\nWhy: ${text.why}\nFix: ${text.fix}\nDocs: ${docs}`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "ToolchainError";
    this.code = template.code;
    this.title = template.title;
    this.docs = docs;
  }
}

/** Typed factories for a catalog: `throw toolchainErrors.denoTooOld({ found, minimum })`. */
export type ToolchainErrorFactories<T extends Record<string, ToolchainErrorTemplate<never>>> = {
  readonly [K in keyof T]: (params: Parameters<T[K]["what"]>[0]) => ToolchainError;
};

/** Builds one factory per catalog entry; a parameter named `cause` becomes the error's cause. */
export function defineErrors<const T extends Record<string, ToolchainErrorTemplate<never>>>(
  templates: T,
): ToolchainErrorFactories<T> {
  const factories: Record<string, unknown> = {};
  for (const [key, template] of Object.entries(templates)) {
    const typed = template as unknown as ToolchainErrorTemplate<Record<string, unknown>>;
    factories[key] = (params: Record<string, unknown>) =>
      new ToolchainError(
        template,
        { what: typed.what(params), why: typed.why(params), fix: typed.fix(params) },
        params?.cause,
      );
  }
  return factories as ToolchainErrorFactories<T>;
}

/** Writes a template once with its parameter type checked in the text functions. */
function entry<P>(template: ToolchainErrorTemplate<P>): ToolchainErrorTemplate<P> {
  return template;
}

/** The TAE97xx catalog (titles equal the docs/errors.md headings and the MSBuild messages). */
export const toolchainErrorTemplates = {
  denoNotFound: entry<{ command: string; minimum: string }>({
    code: "TAE9701",
    title: "Deno not found",
    level: "error",
    what: (p) => `"${p.command}" was not found on PATH (or ToyArtDenoCommand).`,
    why: () => "A Game's client is built and synced with Deno (DEV-21).",
    fix: (p) => `Install Deno ${p.minimum} or newer: ${DENO_INSTALL_URL}`,
  }),
  denoTooOld: entry<{ found: string; minimum: string }>({
    code: "TAE9702",
    title: "Deno too old",
    level: "error",
    what: (p) => `Deno ${p.found} is installed; the engine needs ${p.minimum} or newer.`,
    why: () => "The engine's TypeScript and tasks rely on features of the minimum Deno version.",
    fix: (p) => `Run \`deno upgrade\` (or install Deno ${p.minimum}+: ${DENO_INSTALL_URL}).`,
  }),
  dotnetSdkMissing: entry<{ found: readonly string[]; minimum: string }>({
    code: "TAE9703",
    title: ".NET SDK missing or old",
    level: "error",
    what: (p) =>
      p.found.length === 0
        ? `No .NET SDK was found (\`dotnet --list-sdks\`); the engine needs ${p.minimum} or newer.`
        : `Found .NET SDKs ${p.found.join(", ")}; the engine needs ${p.minimum} or newer.`,
    why: () => "The Game server builds with the .NET SDK pinned in global.json.",
    fix: (p) => `Install the .NET SDK ${p.minimum} or newer: ${DOTNET_INSTALL_URL}`,
  }),
  clientFolderNotFound: entry<{ directory: string }>({
    code: "TAE9704",
    title: "Client folder not found",
    level: "error",
    what: (p) => `No deno.json in the client folder ${p.directory}.`,
    why: () => "Client Sync copies the engine into the Game's client folder next to deno.json.",
    fix: () =>
      "Keep the client next to the server (../client/) or set <ToyArtClientDirectory> in the server .csproj.",
  }),
  clientSyncFailed: entry<{ step: string; cause: unknown }>({
    code: "TAE9705",
    title: "Client Sync failed",
    level: "error",
    what: (p) => `Could not ${p.step}: ${describe(p.cause)}`,
    why: () => "The Engine Stamp was not written, so the next build retries the sync.",
    fix: () =>
      "Fix the cause above (a deno.json syntax error, a locked file or a full disk) and build again.",
  }),
  clientBuildFailed: entry<{ command: string; directory: string }>({
    code: "TAE9706",
    title: "Client build failed",
    level: "error",
    what: (p) => `\`${p.command}\` failed in ${p.directory}.`,
    why: () => "Publishing embeds the built client, so the build must succeed.",
    fix: () => "Run `deno task build` in client/ to see the error.",
  }),
  builtClientMissing: entry<{ indexHtml: string }>({
    code: "TAE9707",
    title: "Built client missing",
    level: "error",
    what: (p) => `${p.indexHtml} does not exist.`,
    why: () => "A published Game serves its embedded client; without index.html it has none.",
    fix: () => "Run `deno task build` in client/ (or check build.outDir in vite.config.ts).",
  }),
  invalidClientCount: entry<{ value: string }>({
    code: "TAE9708",
    title: "Invalid `--clients` value",
    level: "error",
    what: (p) => `\`--clients ${p.value}\` is not a whole number from 1 to 8.`,
    why: () =>
      "Each client is a browser tab with its own guest Account in one Room, and a Room holds at most 8 Players by default.",
    fix: () => "Pass a number from 1 to 8, for example `deno task dev --clients 2`.",
  }),
  /** `deno task dev --level X`: X is neither a Level name nor a `level.*` Asset ID (M13 §17). */
  invalidDevLevel: entry<{ value: string }>({
    code: "TAE9709",
    title: "Invalid `--level` value",
    level: "error",
    what: (p) =>
      `\`--level ${p.value}\` is neither a Level name (letters and digits, starting with a letter) nor a \`level.*\` Asset ID.`,
    why: () =>
      "The client tabs open `?level=<value>` in the sandbox, which knows Levels by name or by Asset ID.",
    fix: () =>
      "Pass a sandbox Level name or Asset ID, for example `deno task dev --clients 2 --level openWorld`.",
  }),
  /** `deno task template:smoke --template X`: X is not a template short name (M16 §20.3). */
  unknownTemplate: entry<{ value: string; known: string }>({
    code: "TAE9710",
    title: "Unknown template",
    level: "error",
    what: (p) => `\`--template ${p.value}\` is not a template short name (known: ${p.known}).`,
    why: () =>
      "Template smoke generates a Game with `dotnet new <shortName>` from the packed templates: the base template and the three starters.",
    fix: () =>
      "Pass one of toyart-game, toyart-sidescroller, toyart-topdown or toyart-openworld (default toyart-game).",
  }),
};

/** The factories of {@link toolchainErrorTemplates}. */
export const toolchainErrors = defineErrors(toolchainErrorTemplates);

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
