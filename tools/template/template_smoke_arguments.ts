/**
 * The command line and the step list of `deno task template:smoke` (M07 contract §10.2, M16
 * §20.3): `--template <shortName>` picks the base template or a Starter Template, `--mode` the
 * steps, and each template gets its own generated Game name. Pure, so
 * `template_smoke_arguments_test.ts` tests it (`deno task test` runs no .NET).
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** What the smoke test runs: the `dotnet run` path, the Native AOT path, or both. */
export type SmokeMode = "run" | "aot" | "all";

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

/** The parsed command line of `template_smoke.ts`. */
export interface TemplateSmokeArguments {
  /** Which steps run (`--mode`, default `all`). */
  readonly mode: SmokeMode;
  /** Which template generates the Game (`--template`, default `toyart-game`). */
  readonly template: TemplateShortName;
  /** `--dry-run`: print the steps of the mode and run nothing. */
  readonly dryRun: boolean;
  /** `--keep`: leave the temp folder in place for debugging (its path is printed). */
  readonly keep: boolean;
}

const MODES: readonly SmokeMode[] = ["run", "aot", "all"];
const USAGE =
  "usage: deno task template:smoke [--template <shortName>] [--mode run|aot|all] [--dry-run] [--keep]";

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

/**
 * Parses `[--template <shortName>] [--mode run|aot|all] [--dry-run] [--keep]` (`--mode=<m>` and
 * `--template=<t>` also work; the last one wins). Throws a usage error for an unknown flag, a bad
 * mode or a positional argument, and TAE9710 for an unknown template.
 */
export function parseTemplateSmokeArguments(args: readonly string[]): TemplateSmokeArguments {
  let mode: SmokeMode = "all";
  let template: TemplateShortName = BASE_TEMPLATE;
  let dryRun = false;
  let keep = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--mode") {
      mode = parseMode(args[++index]);
    } else if (arg.startsWith("--mode=")) {
      mode = parseMode(arg.slice("--mode=".length));
    } else if (arg === "--template") {
      template = parseTemplate(args[++index]);
    } else if (arg.startsWith("--template=")) {
      template = parseTemplate(arg.slice("--template=".length));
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
  return { mode, template, dryRun, keep };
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
  | "deno-missing"
  | "publish"
  | "server-smoke";

/** A step, what it proves, and the modes that run it. */
export interface SmokeStep {
  readonly id: SmokeStepId;
  /** What it does; `{template}` and `{game}` stand for the template and the Game name. */
  readonly title: string;
  readonly modes: readonly Exclude<SmokeMode, "all">[];
}

/** Every step in the order the script runs them. */
export const SMOKE_STEPS: readonly SmokeStep[] = [
  { id: "pack", title: "dotnet pack the engine into a local feed", modes: ["run", "aot"] },
  {
    id: "install",
    title: "dotnet new install the template package (custom hive)",
    modes: ["run", "aot"],
  },
  {
    id: "new",
    title: "dotnet new {template} -n {game} --engine-source <feed>",
    modes: ["run", "aot"],
  },
  {
    id: "build",
    title: "first dotnet build (Client Sync: stamp, engine copy, Managed Imports)",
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
];

/**
 * The steps `mode` runs for `template`, in order (`all` runs every step), with the template and
 * Game name filled into the titles; the base template's browser step names its Level checks.
 */
export function stepsForMode(
  mode: SmokeMode,
  template: TemplateShortName = BASE_TEMPLATE,
): SmokeStep[] {
  const game = smokeGameName(template);
  return SMOKE_STEPS.filter((step) => mode === "all" || step.modes.includes(mode)).map((step) => {
    let title = step.title.replaceAll("{template}", template).replaceAll("{game}", game);
    if (step.id === "browser" && checksBaseLevels(template)) {
      title += "; the generated yard and the Open World";
    }
    return { ...step, title };
  });
}
