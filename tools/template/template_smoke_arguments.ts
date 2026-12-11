/**
 * The command line and the step list of `deno task template:smoke` (M07 contract §10.2, M16
 * §20.3, M17 §12.4, §14.3): `--template <shortName>` picks the base template or a Starter
 * Template, `--mode` the steps, `--packages` / `--feed` + `--version` where the engine packages
 * come from, and each template gets its own generated Game name. Pure, so
 * `template_smoke_arguments_test.ts` tests it (`deno task test` runs no .NET).
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";

/**
 * What the smoke test runs: the `dotnet run` path, the Native AOT path, both (`all`), or the
 * Docker image of the Game (`docker`, opt-in: it needs a Docker engine).
 */
export type SmokeMode = "run" | "aot" | "all" | "docker";

/** The short names of the templates in the package (`dotnet new <shortName>`), base first. */
export const TEMPLATE_SHORT_NAMES = [
  "toyart-game",
  "toyart-sidescroller",
  "toyart-topdown",
  "toyart-openworld",
] as const;

/** A template short name. */
export type TemplateShortName = typeof TEMPLATE_SHORT_NAMES[number];

/** The base template, the default of `--template`. */
export const BASE_TEMPLATE: TemplateShortName = "toyart-game";

/**
 * Where the engine packages come from: packed from this repository (default), the `.nupkg` files
 * in a folder (`--packages <dir>`), or a remote NuGet feed (`--feed <url> --version <v>`).
 */
export type PackageSource =
  | { readonly kind: "pack" }
  | { readonly kind: "folder"; readonly dir: string }
  | { readonly kind: "feed"; readonly url: string; readonly version: string };

/** The parsed command line of `template_smoke.ts`. */
export interface TemplateSmokeArguments {
  /** Which steps run (`--mode`, default `all`). */
  readonly mode: SmokeMode;
  /** Which template generates the Game (`--template`, default `toyart-game`). */
  readonly template: TemplateShortName;
  /** Where the engine packages come from (`--packages`, `--feed` + `--version`). */
  readonly source: PackageSource;
  /** `--dry-run`: print the steps of the mode and run nothing. */
  readonly dryRun: boolean;
  /** `--keep`: leave the temp folder (and in docker mode the image and volume) in place. */
  readonly keep: boolean;
}

const MODES: readonly SmokeMode[] = ["run", "aot", "all", "docker"];
const USAGE = "usage: deno task template:smoke [--template <shortName>] " +
  "[--mode run|aot|all|docker] [--packages <dir> | --feed <url> --version <v>] [--dry-run] [--keep]";

function parseMode(value: string | undefined): SmokeMode {
  if (value === undefined || value === "") throw new Error(`--mode needs a value; ${USAGE}`);
  if (!(MODES as readonly string[]).includes(value)) {
    throw new Error(`unknown mode ${JSON.stringify(value)}; ${USAGE}`);
  }
  return value as SmokeMode;
}

/** A known short name, or TAE9710 (the message lists the known ones). */
function parseTemplate(value: string | undefined): TemplateShortName {
  if (value === undefined || value === "") throw new Error(`--template needs a value; ${USAGE}`);
  if (!(TEMPLATE_SHORT_NAMES as readonly string[]).includes(value)) {
    throw toolchainErrors.unknownTemplate({ value, known: TEMPLATE_SHORT_NAMES.join(", ") });
  }
  return value as TemplateShortName;
}

/** The value of an option that needs one, or a usage error. */
function optionValue(name: string, value: string | undefined): string {
  if (value === undefined || value === "" || value.startsWith("--")) {
    throw new Error(`${name} needs a value; ${USAGE}`);
  }
  return value;
}

/** The value options of the command line: `--name value` or `--name=value`. */
const VALUE_OPTIONS = ["--mode", "--template", "--packages", "--feed", "--version"] as const;
type ValueOption = typeof VALUE_OPTIONS[number];

/**
 * Parses `[--template <shortName>] [--mode run|aot|all|docker] [--packages <dir> | --feed <url>
 * --version <v>] [--dry-run] [--keep]` (`--<option>=<value>` also works; the last one wins).
 * Throws a usage error for an unknown flag, a bad mode, a positional argument, `--packages` with
 * `--feed`, `--feed` without `--version` (or the reverse) and `--mode docker` with `--feed` (the
 * image build reads the packages from its build context); TAE9710 for an unknown template.
 */
export function parseTemplateSmokeArguments(args: readonly string[]): TemplateSmokeArguments {
  let mode: SmokeMode = "all";
  let template: TemplateShortName = BASE_TEMPLATE;
  let packages: string | null = null;
  let feed: string | null = null;
  let version: string | null = null;
  let dryRun = false;
  let keep = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const equals = arg.indexOf("=");
    const name = equals > 0 ? arg.slice(0, equals) : arg;
    if ((VALUE_OPTIONS as readonly string[]).includes(name)) {
      const value = equals > 0 ? arg.slice(equals + 1) : args[++index];
      const option = name as ValueOption;
      if (option === "--mode") mode = parseMode(value);
      else if (option === "--template") template = parseTemplate(value);
      else if (option === "--packages") packages = optionValue(option, value);
      else if (option === "--feed") feed = optionValue(option, value);
      else version = optionValue(option, value);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--keep") {
      keep = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option ${arg}; ${USAGE}`);
    } else {
      throw new Error(`unexpected argument ${JSON.stringify(arg)}; ${USAGE}`);
    }
  }
  const source = packageSource(packages, feed, version);
  if (mode === "docker" && source.kind === "feed") {
    throw new Error(`--mode docker packs or reads --packages; it cannot use --feed; ${USAGE}`);
  }
  return { mode, template, source, dryRun, keep };
}

/** The package source of the three options, or a usage error for a combination that is not one. */
function packageSource(
  packages: string | null,
  feed: string | null,
  version: string | null,
): PackageSource {
  if (packages !== null && (feed !== null || version !== null)) {
    throw new Error(`--packages cannot be combined with --feed or --version; ${USAGE}`);
  }
  if (packages !== null) return { kind: "folder", dir: packages };
  if (feed !== null && version === null) throw new Error(`--feed needs --version; ${USAGE}`);
  if (version !== null && feed === null) throw new Error(`--version needs --feed; ${USAGE}`);
  if (feed !== null && version !== null) return { kind: "feed", url: feed, version };
  return { kind: "pack" };
}

/**
 * The generated Game's name (`dotnet new -n`) for a template: `SmokeGame` for the base,
 * `SmokeSidescroller`, `SmokeTopdown` and `SmokeOpenworld` for the starters.
 */
export function smokeGameName(template: TemplateShortName): string {
  const name = template.replace(/^toyart-/, "");
  return `Smoke${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * True when the browser step also checks the base template's own Levels: the generated `yard`
 * (M12 §15.2) and the Open World (M13 §17). The starters get the boot check only.
 */
export function checksBaseLevels(template: TemplateShortName): boolean {
  return template === BASE_TEMPLATE;
}

/** One step of the smoke test (§10.2), named so the script and the dry run share one list. */
export type SmokeStepId =
  | "pack"
  | "install"
  | "new"
  | "build"
  | "rebuild"
  | "check"
  | "codegen"
  | "test"
  | "browser"
  | "download"
  | "frame-budget"
  | "deno-missing"
  | "publish"
  | "server-smoke"
  | "docker-build"
  | "docker-run"
  | "docker-restart";

/** A step, what it proves, and the modes that run it. */
export interface SmokeStep {
  readonly id: SmokeStepId;
  /** What it does; `{template}` and `{game}` stand for the template and the Game name. */
  readonly title: string;
  readonly modes: readonly Exclude<SmokeMode, "all">[];
  /** Since M23 §3.2: true for a step only the Starter Templates run (the base template skips it). */
  readonly startersOnly?: true;
}

/** Every step in the order the script runs them. */
export const SMOKE_STEPS: readonly SmokeStep[] = [
  {
    id: "pack",
    title: "dotnet pack the engine into a local feed",
    modes: ["run", "aot", "docker"],
  },
  {
    id: "install",
    title: "dotnet new install the template package (custom hive)",
    modes: ["run", "aot", "docker"],
  },
  {
    id: "new",
    title: "dotnet new {template} -n {game} --engine-source <feed>",
    modes: ["run", "aot", "docker"],
  },
  {
    id: "build",
    title: "first dotnet build (Client Sync: stamp, engine copy and version, Managed Imports)",
    modes: ["run"],
  },
  { id: "rebuild", title: "second dotnet build changes no file under client/", modes: ["run"] },
  { id: "check", title: "deno task check in client/", modes: ["run"] },
  {
    id: "codegen",
    title: "deno task codegen:check in client/ (the Game protocol files match protocol/schema.ts)",
    modes: ["run"],
  },
  {
    id: "test",
    title: "dotnet test --solution {game}.slnx (RoomFixture tests), then deno task test in client/",
    modes: ["run"],
  },
  {
    id: "browser",
    title:
      "dotnet run + Playwright: __toyart.state().ready, Room join, F1 round trip, no console errors",
    modes: ["run"],
  },
  {
    id: "download",
    title: "automation build + vite preview: __toyart.loadReport() within the 3 MB download " +
      "budget (TAE9730, download-report.json)",
    modes: ["run"],
  },
  {
    id: "frame-budget",
    title: "dotnet run + Playwright: the start Level at low and high within the frame budget " +
      "(TAE9733, frame-budget-{template}.json)",
    modes: ["run"],
    startersOnly: true,
  },
  {
    id: "deno-missing",
    title: "dotnet build without Deno on PATH fails with TAE9701",
    modes: ["run"],
  },
  {
    id: "publish",
    title: "dotnet publish -c Release -r <runner rid> (Native AOT)",
    modes: ["aot"],
  },
  {
    id: "server-smoke",
    title: "server:smoke checks on the published Game binary",
    modes: ["aot"],
  },
  {
    id: "docker-build",
    title: "docker build the Game's image; at most 100,000,000 bytes (TAE9715)",
    modes: ["docker"],
  },
  {
    id: "docker-run",
    title: "docker run on a new volume: /healthz, /readyz, register an Account",
    modes: ["docker"],
  },
  {
    id: "docker-restart",
    title: "replace the container on the same volume: /healthz, sign in with the same Account",
    modes: ["docker"],
  },
];

/** The title of the `pack`, `install` and `new` steps for a package source other than packing. */
function sourceTitle(step: SmokeStep, source: PackageSource, mode: SmokeMode): string {
  if (step.id === "pack" && source.kind === "folder") {
    return `use the packed files in ${source.dir} (no pack)`;
  }
  if (step.id === "pack" && source.kind === "feed") {
    return `no pack: the packages come from ${source.url} at ${source.version}`;
  }
  if (step.id === "install" && source.kind === "feed") {
    return `dotnet new install ToyArtEngine.Templates::${source.version} --add-source ${source.url} (custom hive)`;
  }
  if (step.id === "new" && source.kind === "feed") {
    return `dotnet new {template} -n {game} --engine-source ${source.url}`;
  }
  if (step.id === "new" && mode === "docker") {
    return "dotnet new {template} -n {game} --engine-source engine-feed; copy the packages into {game}/engine-feed/";
  }
  return step.title;
}

/**
 * The steps `mode` runs for `template`, in order (`all` runs every `run` and `aot` step), with the
 * template, Game name and package source filled into the titles; the base template's browser step
 * names its Level checks.
 */
export function stepsForMode(
  mode: SmokeMode,
  template: TemplateShortName = BASE_TEMPLATE,
  source: PackageSource = { kind: "pack" },
): SmokeStep[] {
  const game = smokeGameName(template);
  const included = (step: SmokeStep) =>
    (step.startersOnly !== true || template !== BASE_TEMPLATE) &&
    (mode === "all"
      ? step.modes.includes("run") || step.modes.includes("aot")
      : step.modes.includes(mode));
  return SMOKE_STEPS.filter(included).map((step) => {
    let title = sourceTitle(step, source, mode).replaceAll("{template}", template)
      .replaceAll("{game}", game);
    if (step.id === "browser" && checksBaseLevels(template)) {
      title += "; the generated yard and the Open World";
    }
    return { ...step, title };
  });
}
