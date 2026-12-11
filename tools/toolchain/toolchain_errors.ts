/**
 * Error catalog of the tooling range TAE97xx (M07 §8): prerequisites, Client Sync, the Game
 * build, `deno task dev --clients` (TAE9708, M09 §12) and the release and Docker tools
 * (TAE9711-TAE9716, M17 §16), the performance budget, benchmark and soak tools (TAE9717-TAE9722,
 * M18 §18), the visual manifest and Art Review sheet (TAE9723-TAE9724, M21 §19), and the CI
 * shard time limit, Shard Path Table and timing history (TAE9725-TAE9727, M24 §10), and `ui:vendor`,
 * the download budget and the UI overflow probe (TAE9728-TAE9732, M22 §20), and the starter frame
 * budget, `probe:fps` Long Frames and `probe:load` (TAE9733-TAE9735, M23 §10). The MSBuild targets
 * raise TAE9701, TAE9704, TAE9706 and TAE9707
 * themselves (with the same titles); the Deno tools raise the rest through the factories below.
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
  /** Errors stop the tool; warnings (TAE9727) are printed and the tool goes on. */
  readonly level: "error" | "warn";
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
  /** `tools/release/release_version.ts`: the tag's X.Y.Z is not `<VersionPrefix>` (M17 §12.2). */
  releaseTagMismatch: entry<{ tag: string; versionPrefix: string }>({
    code: "TAE9711",
    title: "Release tag does not match VersionPrefix",
    level: "error",
    what: (p) =>
      `The tag "${p.tag}" does not name version ${p.versionPrefix} (Directory.Build.props VersionPrefix).`,
    why: () =>
      "Every package of a release carries VersionPrefix plus the tag's pre-release suffix, so the tag and the source must agree (DIST-07).",
    fix: (p) =>
      `Tag v${p.versionPrefix} (optionally with a pre-release suffix such as -preview.1), or bump VersionPrefix first and tag that commit.`,
  }),
  /** `tools/release/changelog.ts --notes <v>`: CHANGELOG.md has no section for the version (M17 §12.2). */
  changelogSectionMissing: entry<{ version: string }>({
    code: "TAE9712",
    title: "No changelog section for the version",
    level: "error",
    what: (p) => `CHANGELOG.md has no "## [${p.version}] - YYYY-MM-DD" section.`,
    why: () => "The release notes of a version are its CHANGELOG.md section (DIST-11).",
    fix: (p) =>
      `Move the entries under [Unreleased] into a "## [${p.version}] - <date>" section before tagging.`,
  }),
  /** `tools/release/changelog.ts`: a `### Breaking` section without its upgrade page (M17 §12.2). */
  upgradePageMissing: entry<{ version: string; page: string }>({
    code: "TAE9713",
    title: "Breaking changes without an upgrade page",
    level: "error",
    what: (p) =>
      `The CHANGELOG.md section ${p.version} lists breaking changes but does not link an existing ${p.page}.`,
    why: () =>
      "Every breaking change ships with an upgrade page that tells Game Developers what to change (DIST-11).",
    fix: (p) =>
      `Write ${p.page} (template in docs/upgrading/README.md) and link it from the section's ### Breaking list.`,
  }),
  /** `tools/release/check_packages.ts`: the packed set is not the five lockstep packages (M17 §12.1). */
  packagesNotLockstep: entry<{ dir: string; problems: readonly string[] }>({
    code: "TAE9714",
    title: "Package set is not lockstep",
    level: "error",
    what: (p) =>
      `The packages in ${p.dir} are not one lockstep release:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "A Game references ToyArtEngine.Server, .Protocol, .Client, .Templates and .Testing at one version; a missing, extra or mismatched package breaks it (DIST-04, DIST-07).",
    fix: () =>
      "Pack every project from one commit with one version (dotnet pack -c Release -o artifacts/packages) and give each package a README and the MIT license expression.",
  }),
  /** `template:smoke --mode docker`: the built image is larger than the limit (M17 §14.3). */
  dockerImageTooLarge: entry<{ image: string; bytes: number; limitBytes: number }>({
    code: "TAE9715",
    title: "Docker image over the size limit",
    level: "error",
    what: (p) => `The image ${p.image} is ${p.bytes} bytes; the limit is ${p.limitBytes} bytes.`,
    why: () =>
      "The template's Dockerfile ships only the Native AOT server on a chiseled base image; a bigger image means something extra was copied in (SRV-23).",
    fix: () =>
      "Check the Dockerfile's runtime stage and .dockerignore: copy only the published server (no *.dbg, *.pdb, SDK or client sources).",
  }),
  /** `template:smoke --mode docker`: no Docker engine to run (M17 §14.3). */
  dockerNotFound: entry<{ command: string }>({
    code: "TAE9716",
    title: "Docker not found",
    level: "error",
    what: (p) => `"${p.command}" was not found on PATH or its engine did not answer.`,
    why: () =>
      "The docker mode builds and runs the generated Game's image with a local Docker engine.",
    fix: () => "Install Docker (and start its engine), or run another mode such as --mode run.",
  }),
  /** `bench:check`: a benchmark over its baseline after the rerun, or over an absolute limit (M18 §15.1). */
  benchmarkOverBudget: entry<{ problems: readonly string[] }>({
    code: "TAE9717",
    title: "Benchmark over budget",
    level: "error",
    what: (p) => `Benchmarks over budget:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "A calibrated ratio more than the regression tolerance (10 %) above its baseline, confirmed by a rerun, or a server bench over its absolute PERF-04 limit, is a performance regression (PERF-11, ADR 0117).",
    fix: () =>
      "Profile the named bench and fix the regression; if the slowdown is intended, accept new baselines from the CI bench artifact (deno task bench:accept).",
  }),
  /** `perf:check`: a bundle group over its baseline or the core budget (M18 §15.3). */
  bundleOverBudget: entry<{ problems: readonly string[] }>({
    code: "TAE9718",
    title: "Bundle over budget",
    level: "error",
    what: (p) => `Bundles over budget:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "A bundle group (gzip) more than 10 % above its accepted baseline, or a core size above 1.5 MB (PERF-03), makes the Game slower to load (PERF-11, ADR 0117).",
    fix: () =>
      "Move the new code behind import() or drop the dependency; if the growth is intended, accept the new sizes (deno task perf:accept).",
  }),
  /** `bench:check` / `perf:check`: a measurement without a baseline; reported, passes (M18 §15). */
  missingBaseline: entry<{ ids: readonly string[] }>({
    code: "TAE9719",
    title: "No baseline",
    level: "error",
    what: (p) => `No baseline in tools/perf/budgets.json for: ${p.ids.join(", ")}.`,
    why: () =>
      "Regressions are measured against accepted baselines; a new bench or app has none yet, so it is reported and passes (a warning, not a failure).",
    fix: () =>
      "Accept baselines once: deno task bench:accept <the CI bench-results artifact> or deno task perf:accept.",
  }),
  /** `soak`: a check of the soak report failed (M18 §16.3). */
  soakCheckFailed: entry<{ checks: readonly string[] }>({
    code: "TAE9720",
    title: "Soak check failed",
    level: "error",
    what: (p) => `Soak checks failed:\n- ${p.checks.join("\n- ")}`,
    why: () =>
      "The soak run (QA-07) needs server ticks within 10 ms, at most 16 KB/s downstream per client, no memory growth, no desync and no unexpected disconnect (PERF-04).",
    fix: () =>
      "Open the soak report (--report) for the samples of the failed check, and profile the Room tick phases (GET /api/admin/rooms/{id} tickProfile).",
  }),
  /** `soak`: the run could not start (server, bots, Admin API Key) (M18 §16.3). */
  soakSetupFailed: entry<{ step: string; cause: unknown }>({
    code: "TAE9721",
    title: "Soak setup failed",
    level: "error",
    what: (p) => `The soak setup failed at ${p.step}: ${describe(p.cause)}.`,
    why: () =>
      "A soak needs a running DevHost (started by the tool, or --url with TOYART_SOAK_ADMIN_KEY), the Open World Level and bots that can sign in and join.",
    fix: () =>
      "Check the .NET SDK (deno task doctor), the --url and TOYART_SOAK_ADMIN_KEY, and the --level Asset ID.",
  }),
  /** `tools/perf/budgets.ts`: the budget file is unreadable or invalid (M18 §4.1). */
  invalidBudgetFile: entry<{ path: string; problems: readonly string[] }>({
    code: "TAE9722",
    title: "Invalid budget file",
    level: "error",
    what: (p) => `${p.path} is invalid:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "The budget file (type perfBudgets, formatVersion 1) holds the PERF limits and the accepted baselines every perf check reads (ADR 0117).",
    fix: () =>
      "Fix the listed fields by hand (limits only); bundles and benchmarks are written by perf:accept and bench:accept.",
  }),
  /** `tools/visual/visual_manifest.ts`: a version 1 visual manifest (M21 §17.2). */
  visualManifestV1: entry<{ path: string }>({
    code: "TAE9723",
    title: "Visual manifest version 1",
    level: "error",
    what: (p) => `${p.path} is a version 1 visual manifest.`,
    why: () =>
      "Visual manifest version 2 adds the ultra Quality, frozen-time cases, per-case thresholds with a reason and waitFor; version 1 is no longer read.",
    fix: () =>
      'Migrate it to version 2: set "version": 2, add "ultra" to programBudget and give every thresholds override a thresholdReason.',
  }),
  /** `deno task art:sheet`: a capture failed (M21 §17.3). */
  artSheetCaptureFailed: entry<{ subject: string; errors: readonly string[] }>({
    code: "TAE9724",
    title: "Art Review capture failed",
    level: "error",
    what: (p) => `art:sheet could not capture "${p.subject}":\n- ${p.errors.join("\n- ")}`,
    why: () =>
      "Every Art Review sheet cell must render without page errors; a failed subject would hide a broken look.",
    fix: () =>
      "Open the subject's page with the same URL, fix the errors it logs, and run art:sheet again.",
  }),
  /** The CI gate: a SwiftShader e2e shard ran over `SHARD_LIMIT_MINUTES` (M24 §7.1, a warning). */
  shardOverLimit: entry<{ shard: string; minutes: number; limitMinutes: number }>({
    code: "TAE9725",
    title: "Shard over its time limit",
    level: "warn",
    what: (p) =>
      `The e2e shard "${p.shard}" ran ${p.minutes.toFixed(1)} minutes (limit ${p.limitMinutes}).`,
    why: () =>
      "Every e2e shard should stay under its time limit so a run finishes in time; the CI gate reports it on every run and never fails on it (ADR 0136).",
    fix: () =>
      "Rebalance the shard (apps/sandbox/e2e/shard_weights.json) or split it into more shards.",
  }),
  /** `ci_paths.ts`: a Shard Path Table rule names a shard the plan does not have (M24 §8). */
  unknownShardInPathTable: entry<{ shards: readonly string[] }>({
    code: "TAE9726",
    title: "Shard Path Table names a shard that does not exist",
    level: "error",
    what: (p) => `The Shard Path Table names unknown shards: ${p.shards.join(", ")}.`,
    why: () =>
      "Every rule of SHARD_PATH_RULES selects shards of the CI plan by name; an unknown name would silently select nothing.",
    fix: () =>
      "Fix the rule in apps/sandbox/e2e/ci_paths.ts to name existing shards (apps/sandbox/e2e/ci_shards.ts).",
  }),
  /** `deno task ci:history`: no previous timing history artifact (M24 §9); a warning. */
  noPreviousTimingHistory: entry<{ reason: string }>({
    code: "TAE9727",
    title: "No previous timing history",
    level: "warn",
    what: (p) => `No previous timing history: ${p.reason}. A new history starts.`,
    why: () =>
      "The Timing History is chained from one nightly run's artifact to the next; it expires after 90 days, and the first run has none.",
    fix: () => "None needed; the next nightly runs extend the new history.",
  }),
  /** `deno task ui:vendor --check`: vendored fonts or generated font files differ (M22 §4.1). */
  uiFontsOutOfDate: entry<{ files: readonly string[] }>({
    code: "TAE9728",
    title: "Vendored fonts out of date",
    level: "error",
    what: (p) =>
      `These vendored font files differ from the pinned packages:\n- ${p.files.join("\n- ")}`,
    why: () =>
      "packages/ui/assets/fonts/, the OFL.txt licences and font_faces.g.ts, studio_font_faces.g.ts and font_metrics.g.ts are generated from the @fontsource-variable packages the root deno.json pins (ADR 0138).",
    fix: () =>
      "Run `deno install`, then `deno task ui:vendor`, and commit the result; never edit these files by hand.",
  }),
  /** `deno task ui:vendor`: the icon sprite is stale or an icon is invalid (M22 §5.1). */
  uiIconsOutOfDate: entry<{ problems: readonly string[] }>({
    code: "TAE9729",
    title: "Icon sprite out of date or invalid",
    level: "error",
    what: (p) => `The icon sprite cannot be accepted:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "toy-icons.svg, LICENSE-lucide.txt and icon_names.g.ts are generated from tools/ui/icons.json; every icon is on the 24 px grid with 2 px round strokes, every engine icon starts with its licence header, and every name is used once (ADR 0139).",
    fix: () =>
      "Fix the icon or tools/ui/icons.json (a Lucide source must be a canonical lucide-static name), then run `deno task ui:vendor` and commit the result.",
  }),
  /** The download budget: a First Playable Set is over its limit (M22 §18). */
  downloadBudgetExceeded: entry<
    {
      app: string;
      totalBytes: number;
      limitBytes: number;
      largest: readonly { path: string; bytes: number }[];
    }
  >({
    code: "TAE9730",
    title: "First Playable Set over budget",
    level: "error",
    what: (p) =>
      `${p.app}: the First Playable Set is ${p.totalBytes} bytes, the limit is ${p.limitBytes}. Largest: ${
        p.largest.map(({ path, bytes }) => `${path} ${bytes}`).join(", ")
      }.`,
    why: () =>
      "Everything a production build fetches before its first playable Frame counts against the download budget in tools/perf/budgets.json (ADR 0141).",
    fix: () =>
      "Load the largest resources lazily (after firstPlayable), shrink them, or raise the limit with a reason in the same change.",
  }),
  /** The download budget: a static asset of the First Playable Set has no file in `dist/` (M22 §18). */
  downloadMeasurementIncomplete: entry<{ app: string; paths: readonly string[] }>({
    code: "TAE9732",
    title: "First Playable Set not measurable",
    level: "error",
    what: (p) =>
      `${p.app}: ${p.paths.length} static asset(s) the page fetched have no file in the measured dist/: ${
        p.paths.join(", ")
      }.`,
    why: () =>
      "A missing script, style sheet, font, texture or document would count as zero bytes, so the download budget would pass however large the real download is (ADR 0141).",
    fix: () =>
      "Measure the dist/ folder the page was served from (the same build, without a base path the page adds), then rerun the check.",
  }),
  /** The UI overflow probe: an element clips or leaves the safe viewport (M22 §19.3). */
  uiOverflow: entry<{ testCase: string; selector: string; sizes: string }>({
    code: "TAE9731",
    title: "UI element overflows",
    level: "error",
    what: (p) => `${p.testCase}: "${p.selector}" clips or leaves the safe viewport (${p.sizes}).`,
    why: () =>
      "Every Screen, HUD and dialogue element has to fit at every probed viewport, text scale and in the pseudo-locale (+40 % text length).",
    fix: () =>
      "Let the element wrap or grow (no fixed widths for text), or move it inside the safe area.",
  }),
  /**
   * The starters' `frame-budget` step of `template:smoke`: a case over its draw-call or triangle
   * limit (M23 §3.2). `drawCalls`, `limit` and `largestPassDraws` count `measure` (default draw
   * calls).
   */
  starterOverFrameBudget: entry<
    {
      template: string;
      testCase: string;
      drawCalls: number;
      limit: number;
      largestPass: string;
      largestPassDraws: number;
      measure?: "draw calls" | "triangles";
    }
  >({
    code: "TAE9733",
    title: "Starter over the frame budget",
    level: "error",
    what: (p) =>
      `${p.template} "${p.testCase}": ${p.drawCalls} ${
        p.measure ?? "draw calls"
      }, the limit is ${p.limit}. Largest pass: ${p.largestPass} (${p.largestPassDraws}).`,
    why: () =>
      "Every Starter Template must stay within the frame budget a Game Developer copies from it (M23 I1).",
    fix: () =>
      "Reduce the draw calls or triangles of the largest pass (batching, culling, fewer or lighter decor pieces); never raise the limit (M23 I1).",
  }),
  /** `probe:fps`: a Long Frame after warm-up (M23 §7.4). */
  longFrameAfterWarmUp: entry<{ app: string; frames: readonly string[] }>({
    code: "TAE9734",
    title: "Long Frame after warm-up",
    level: "error",
    what: (p) =>
      `${p.app}: ${p.frames.length} Long Frame(s) after warm-up:\n- ${p.frames.join("\n- ")}`,
    why: () =>
      "After warm-up no worked Frame may take longer than limits.frame.longFrameMs of the Budget File (LONG_FRAME_MS, 50 ms); a Long Frame is a visible hitch.",
    fix: () =>
      "Fix the attributed cause: slice the named Work Queue, speed up the named System or render work, or move the script outside the Frame.",
  }),
  /** `probe:load`: the cold first playable time or the warm ratio over its limit (M23 §8.1). */
  loadProbeOverBudget: entry<
    { app: string; measure: string; value: number; limit: number; unit: string }
  >({
    code: "TAE9735",
    title: "Load probe over budget",
    level: "error",
    what: (p) => `${p.app}: ${p.measure} is ${p.value}${p.unit}, the limit is ${p.limit}${p.unit}.`,
    why: () =>
      "The cold first playable time and the warm-to-cold ratio are held to the limits of tools/perf/budgets.json (M23 §8).",
    fix: () =>
      "Load less before the first playable Frame or make the Generation Cache cover more; never raise the limit (M23 I1).",
  }),
};

/** The factories of {@link toolchainErrorTemplates}. */
export const toolchainErrors = defineErrors(toolchainErrorTemplates);

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
