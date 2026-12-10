/**
 * `deno task check:bundle`: verify that the plain production builds in `apps/sandbox/dist` and
 * `apps/demo/dist` (from `deno task build`, without `VITE_TOYART_AUTOMATION`) are gated like a
 * production build (owner decision 1, §8.5 of docs/architecture/m01-runtime-api.md):
 *
 * 1. Vite replaced every `import.meta.env` (otherwise `build_flags.ts` would treat the bundle as a
 *    dev build and install `window.__toyart`);
 * 2. the replaced env object says `DEV:!1` and never `DEV:!0`;
 * 3. it does not set `VITE_TOYART_AUTOMATION` to "true";
 * 4. Rapier (its inlined WASM) sits in exactly one chunk of its own that the page does not load
 *    eagerly: not an entry chunk of `index.html`, not a `<link rel="modulepreload">` of it, and not
 *    reachable from an entry chunk through static imports. So the physics engine arrives through
 *    the dynamic import in `load_rapier.ts` (M02 contract §0, ADR 0028, invariant P10). A Rapier
 *    chunk holds both the inlined-WASM marker and `rawintegrationparameters` (KTX2Loader's chunk
 *    inlines the zstd decoder WASM, so the marker alone is not enough; M04 §17.5);
 * 5. M04 §17.5, D15: three's glTF addons (GLTFLoader, KTX2Loader, DRACOLoader, MeshoptDecoder,
 *    SkeletonUtils) are not in eager chunks; no chunk carries the dev content channel
 *    (`toyart:content-changed`), a `window.toyart =` install, `@gltf-transform` or `ktx2-encoder`;
 * 6. `dist/content/assets.manifest.json` exists, every file it lists exists in `dist/content/` with
 *    its SHA-256, and there is no `dist/content/source/`;
 * 7. M05 §19.5, I13, the dev gate of §15.2: no emitted chunk is named after a dev panel module
 *    (`mount_dev_panels`, `console_panel`, `dev_tools_panel`, M09's `network_panel`, M22's
 *    `tool_dock` and `profiler_panel`) and no chunk
 *    carries the panel markers or the built-in Console Commands (FORBIDDEN_STRINGS); Preact's marker is in no eager
 *    chunk of either app and in no chunk of the demo; `@preact/signals-core`'s marker is in at most
 *    one chunk per app (a second copy crashes);
 * 8. M08 E1: no editor without the opt-in: no chunk contains the editor marker
 *    (`data-toyart-editor`), no chunk is named after an editor module, and the env object does
 *    not set `VITE_TOYART_EDITOR` to "true".
 * 9. M22 §2.3: no emitted file is an Inter or JetBrains Mono font or the Studio font table
 *    (STUDIO_FONT_ASSET_PREFIXES): the Studio fonts load only with the editor or the dev tools.
 *
 * It also reports the gzip size of the eager chunks and their growth over the M05 builds; growth
 * above the M06 budget (8 kB, for `@toyart/net` and its engine glue) is a warning, growth above the
 * cap ({@link ENTRY_GROWTH_CAP_BYTES}, 80 kB again since M24) fails the check (M06 contract §16.4).
 *
 * Run it right after `deno task build`; `deno task e2e` rebuilds both `dist` folders with
 * automation on, so running this after the e2e build fails on purpose.
 *
 * @module
 */

/** The app builds this check covers, relative to the repository root. */
const APPS = ["apps/sandbox", "apps/demo"] as const;

/** Start of every inlined WebAssembly module in base64 (the "\0asm" magic plus version 1). */
const INLINED_WASM = "AGFzbQEAAAA";

/**
 * A string only Rapier's bindings contain (with INLINED_WASM it identifies the Rapier chunk): the
 * wasm-bindgen export names (`rawintegrationparameters_new`, ...) survive minification, the class
 * name `RawIntegrationParameters` does not (M04 §17.5 implementation note).
 */
const RAPIER_MARKER = "rawintegrationparameters";

/** One string per three.js addon that survives minification (verified in the Vite 8.3.8 build). */
export const ADDON_MARKERS: Readonly<Record<string, string>> = {
  GLTFLoader: "THREE.GLTFLoader",
  KTX2Loader: "THREE.KTX2Loader",
  DRACOLoader: "THREE.DRACOLoader",
  MeshoptDecoder: "meshopt_decodeVertexBuffer",
  SkeletonUtils: "preserveBonePositions",
};

/**
 * Strings no production chunk may contain: the dev content channel, the console install and the
 * importer (D15); the dev console, dev tools panel and M09 Network panel markers and the `teleport`
 * built-in's doc, which stands for the built-in Console Commands module (M05 §19.5, I13); the
 * markers of the test kits (M24 §2.3): `NET_TESTING_MARKER` of `@toyart/net/testing` (the net
 * fakes) and `ENGINE_TESTING_MARKER` of `@toyart/engine/testing` (every Test World; a bundle with
 * `createTestWorld` alone never reaches the net fakes). M22 §2.3: the Studio Theme (the attribute
 * every Studio rule is scoped by) loads only with the editor or the dev tools.
 */
export const FORBIDDEN_STRINGS: readonly string[] = [
  "toyart:content-changed",
  "window.toyart =",
  "window.toyart=",
  "@gltf-transform",
  "ktx2-encoder",
  "data-toyart-dev-console",
  "data-toyart-dev-tools",
  "data-toyart-dev-panel",
  "Teleports the Player Character",
  "toyart-net-testing",
  "toyart-engine-testing",
  "data-toyart-studio",
];

/** Module names of the lazily imported dev panels; no plain production chunk is named after one. */
export const DEV_PANEL_MODULES: readonly string[] = [
  "mount_dev_panels",
  "console_panel",
  "dev_tools_panel",
  "network_panel",
  "tool_dock",
  "profiler_panel",
];

/**
 * M22 §2.3: Inter and JetBrains Mono belong to the Studio Theme (editor and dev tools) only. A plain
 * production build emits no file whose name starts with one of these (the vendored WOFF2 files and
 * the `studio_font_faces.g.ts` table chunk).
 */
export const STUDIO_FONT_ASSET_PREFIXES: readonly string[] = [
  "inter-",
  "jetbrains-mono-",
  "studio_font_faces",
];

/** Emitted files of a Studio font or its table: Inter and JetBrains Mono reached a plain build. */
export function studioFontAssetProblems(fileNames: readonly string[]): string[] {
  return fileNames
    .filter((name) => STUDIO_FONT_ASSET_PREFIXES.some((prefix) => name.startsWith(prefix)))
    .map((name) => `${name}: a Studio font file was emitted (Studio fonts are editor-only, §2.3)`);
}

/**
 * M08 E1: the attribute on the editor's root (and every editor CSS selector). The engine never
 * writes it, so it appears only in editor code.
 */
export const EDITOR_MARKER = "data-toyart-editor";

/** Module names of `@toyart/editor` a lazily loaded editor chunk would be named after. */
export const EDITOR_MODULES: readonly string[] = [
  "editor_session",
  "editor_shell",
  "editor_css",
  "toyart_editor",
];

/**
 * E1 (M08 §1): a plain production build carries no editor: no chunk contains the editor marker and
 * no chunk is named after an editor module (the literal editor gate was folded).
 */
export function editorProblems(
  codeOf: ReadonlyMap<string, string>,
  chunkNames: readonly string[],
): string[] {
  const problems: string[] = [];
  for (const [chunk, code] of codeOf) {
    if (code.includes(EDITOR_MARKER)) {
      problems.push(
        `${chunk}: contains "${EDITOR_MARKER}" (editor code in a build without the opt-in)`,
      );
    }
  }
  for (const name of chunkNames) {
    if (EDITOR_MODULES.some((module) => name.includes(module))) {
      problems.push(
        `${name}: an editor chunk was emitted (the literal editor gate was not folded)`,
      );
    }
  }
  return problems;
}

/**
 * E1 with the opt-in (`toyartVite({ editor: true })`): the editor may be bundled, but only in
 * chunks the page loads on demand, never in an eager one.
 */
export function editorEagerProblems(
  codeOf: ReadonlyMap<string, string>,
  eager: ReadonlySet<string>,
): string[] {
  return [...eager].filter((chunk) => (codeOf.get(chunk) ?? "").includes(EDITOR_MARKER))
    .map((chunk) => `${chunk}: the editor is in an eager chunk`);
}

/** A string Preact's runtime keeps after minification (the JSX prop it special-cases). */
export const PREACT_MARKER = "dangerouslySetInnerHTML";

/** A string `@preact/signals-core` keeps after minification (its cycle error). */
export const SIGNALS_MARKER = "Cycle detected";

/** Chunk files named after a dev panel module (the dev gate of §15.2 was not folded). */
export function devPanelChunkProblems(chunkNames: readonly string[]): string[] {
  return chunkNames
    .filter((name) => DEV_PANEL_MODULES.some((module) => name.includes(module)))
    .map((name) => `${name}: a dev panel chunk was emitted (the literal dev gate was not folded)`);
}

/**
 * Preact and signals placement (M05 §19.5): Preact in no eager chunk (and, with `noPreact`, in no
 * chunk at all: the demo never imports it), the signals runtime in at most one chunk.
 */
export function preactProblems(
  codeOf: ReadonlyMap<string, string>,
  eager: ReadonlySet<string>,
  noPreact: boolean,
): string[] {
  const problems: string[] = [];
  const signals: string[] = [];
  for (const [chunk, code] of codeOf) {
    if (code.includes(PREACT_MARKER)) {
      if (noPreact) problems.push(`${chunk}: contains Preact, which this app never imports`);
      else if (eager.has(chunk)) problems.push(`${chunk}: Preact is in an eager chunk`);
    }
    if (code.includes(SIGNALS_MARKER)) signals.push(chunk);
  }
  if (signals.length > 1) {
    problems.push(`@preact/signals-core is bundled ${signals.length} times: ${signals.join(", ")}`);
  }
  return problems;
}

/** True for a chunk that holds Rapier: its inlined WASM and its bindings. */
export function isRapierChunk(code: string): boolean {
  return code.includes(INLINED_WASM) && code.includes(RAPIER_MARKER);
}

/** Addons whose marker appears in an eager chunk (they must load through dynamic imports only). */
export function addonProblems(
  codeOf: ReadonlyMap<string, string>,
  eager: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const chunk of eager) {
    const code = codeOf.get(chunk) ?? "";
    for (const [addon, marker] of Object.entries(ADDON_MARKERS)) {
      if (code.includes(marker)) problems.push(`${chunk}: ${addon} is in an eager chunk`);
    }
  }
  return problems;
}

/**
 * M24 §5, I5 (PERF-21, ADR 0135): one string per lazy startup entry that survives minification and
 * appears only in that entry's code: `haptics.lastPlay` (an automation guard name, so the
 * automation members of `automation/load_automation.ts`) and the realtime client's warning about
 * a failed `accessToken` callback (`@toyart/net/realtime`). Since M22 (§2.3) also the Input
 * Recording checks' Action entry rule (`recording_checks.ts`), which only the on-demand recording
 * code (`@toyart/input`'s `recording_loader.ts`) and a Game's own `parseInputRecording` use.
 */
export const LAZY_ENTRY_MARKERS: Readonly<Record<string, string>> = {
  automation: "haptics.lastPlay",
  "@toyart/net/realtime": "the accessToken callback failed",
  "input recording": "flags 0..7 (1 held, 2 pressed, 4 released)",
};

/** Lazy startup entries whose marker appears in an eager chunk (M24 §5, I5). */
export function lazyEntryProblems(
  codeOf: ReadonlyMap<string, string>,
  eager: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const chunk of eager) {
    const code = codeOf.get(chunk) ?? "";
    for (const [entry, marker] of Object.entries(LAZY_ENTRY_MARKERS)) {
      if (code.includes(marker)) {
        problems.push(`${chunk}: the lazy ${entry} entry is in an eager chunk (M24 §5)`);
      }
    }
  }
  return problems;
}

/** Forbidden strings found in one chunk. */
export function forbiddenStringProblems(name: string, code: string): string[] {
  return FORBIDDEN_STRINGS.filter((text) => code.includes(text))
    .map((text) => `${name}: contains "${text}" (dev content machinery in production, D15)`);
}

/** SHA-256 of bytes as the Asset Manifest writes it. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0"));
  return `sha256-${hex.join("")}`;
}

/**
 * Problems with the shipped content (D15): each file the manifest lists, read through `readFile`
 * (undefined when missing), must match its hash; a `source/` folder must not exist.
 */
export async function contentProblems(
  manifestText: string | undefined,
  readFile: (file: string) => Promise<Uint8Array | undefined>,
  hasSourceFolder: boolean,
): Promise<string[]> {
  if (manifestText === undefined) return ["dist/content/assets.manifest.json is missing"];
  const problems: string[] = [];
  if (hasSourceFolder) problems.push("dist/content/source/ was emitted (sources never ship)");
  const manifest = JSON.parse(manifestText) as {
    assets?: Record<string, { file: string; hash: string }>;
  };
  for (const [id, entry] of Object.entries(manifest.assets ?? {})) {
    const bytes = entry.file.includes("..") ? undefined : await readFile(entry.file);
    if (bytes === undefined) {
      problems.push(`${id}: dist/content/${entry.file} is missing`);
    } else if (await sha256(bytes) !== entry.hash) {
      problems.push(`${id}: dist/content/${entry.file} does not match its manifest hash`);
    }
  }
  return problems;
}

/**
 * Eager-chunk gzip bytes of the M05 builds (commit 24b538d, the M05 merge, before any M06 code;
 * plain `deno task build` measured with {@link gzipSize}): the base of the M06 growth budget.
 */
export const M05_EAGER_GZIP_BYTES: Readonly<Record<string, number>> = {
  "apps/sandbox": 323_989,
  "apps/demo": 314_135,
};

/**
 * M06 §16.4: eager growth (gzip) from `@toyart/net` and its engine glue (session restore, the
 * settings mirror) above which the check warns (TUNED).
 */
export const ENTRY_GROWTH_BUDGET_BYTES = 8_000;

/**
 * M06 §16.4: eager growth above the M05 builds that fails the check (TUNED). 12 kB until M10; M10
 * raised it to 16 kB for the client part of Game Actions, `game.room`'s M10 members, data tables
 * and the engine's Game error texts (about 4.3 kB gzip after the Room extras, the Level flow, the
 * table loader and the raw automation codec moved behind `import()`). M12 raised it to 28 kB for
 * Critical Data: the generated codecs of its four messages and the built-in payloads (about 4 kB
 * gzip of `protocol.g.ts`), the Critical Data store and its receipt checks, `game.critical`, the
 * dressing and hold Systems' eager checks, the `criticalData` Resource, the Level Recipe setting
 * format and the critical collider and input Components (about 9.5 kB gzip in all, measured at
 * 25.3 kB growth for the sandbox and 24.0 kB for the demo), after the Critical Data decoder and
 * the preview requests (`critical_receiver.ts`), the dressing (`critical_sync.ts`,
 * `critical_build.ts`) and the ground hold (`critical_hold.ts`) moved behind `import()`. M13 raised
 * it to 45 kB for Open Worlds: the codecs of the protocol v4 messages (about 5.5 kB gzip of
 * `protocol.g.ts`), `client.chunks` with the Chunk Summary and Edit Layer stores and op
 * application, the Level v5 `settings.openWorld` format, the Recenter, activation and hold Systems,
 * `game.openWorld`, the Asset load queue behind `game.assets.loadBundle`, the Streaming Rings and
 * frame budget types, and the `water` and `streamedChunk` Components (measured at 43.7 kB growth
 * for the sandbox and 42.3 kB for the demo), after the Chunk stream itself (`open_world_stream.ts`,
 * the Chunk units and builders) stayed behind the generation `import()`, the Chunk LOD constant
 * moved out of `recipe_placements.ts` so `@toyart/render` no longer pulls the Generators in, and
 * activation, the real Streaming Rings and frame budget, the hold and the edits moved behind the
 * Open World `import()` (`open_world_code.ts`; they were 45.9 kB and 44.7 kB before). 28 kB is
 * out of reach while the protocol v4 codecs and `client.chunks` stay eager: M12 already measured
 * 25.3 kB, and those two alone add more than the 2.7 kB left. M14 raised it to 61 kB for audio
 * (M14 contract §2.3): the `audio` Plugin with its Resource facade (`game.audio`: sfx, music,
 * mixer, synth, settings and caption subscriptions), the `audioSource`, `audioListener`,
 * `impactSound`, `ambienceZone` and `reverbZone` Components, the Sound Ref parser, the bus gain
 * math, the facade's error texts (TAE9801, 9802, 9804, 9806, 9809), the Asset loader
 * registration and the manifest's `import.audio` rules, the Style Preset Audio Feel format, the
 * ui's caption widget facades and CSS, and the engine glue that runs before the runtime: Audio
 * Feel and Quality forwarding, the caption settings, the impact System shell, the TAE9028 check and
 * the `__toyart.audio` facade (measured at 59.1 kB growth for the sandbox and 57.7 kB for the
 * demo). The audio runtime (voices, mixer graph, music sequencer, Toy Synth host), its error texts
 * (TAE9803, 9805, 9807, 9808), the SFX Generators with the shipped SFX Presets, the offline
 * measures, and the glue that only runs once the runtime exists (the Listener pose, impact
 * forwarding, caption cue routing and the recent plays ring) stay behind the one `import()` of
 * `audio_lazy.ts`; the importer's audio error texts (TAE7111..7114) never ship, the `audio.*`
 * console commands are dev-only, and the AudioWorklet processor is a separate asset. The first
 * M14 cap was 65 kB; growth was 61.8 kB and 60.5 kB before that glue and those error texts moved.
 * M15 raised it to 64 kB for music (M15 contract §2.3): the `musicZone` Component, the `midi`
 * Asset loader (bytes only) and the `midi` type in the manifest rules and Asset ID pattern, the
 * facade's music members with their pending request, intensity, overrides, definitions and clock
 * listeners, the facade's own music error text (TAE9813), the engine's `musicTime` Resource and
 * `musicBeat`/`musicSection` events, and the small `__toyart.audio.music` facade (state, stats,
 * the music calls by name and the record forwarding), measured at 63.3 kB growth for the sandbox
 * and 61.2 kB for the demo (63.9 kB and 61.8 kB before the runtime-only error texts and the
 * automation's beat-log start and `started()` wait moved behind `import()`). The sequencer,
 * styles, Toy Instruments, note bank, scheduler, Music Clock, the runtime's music error texts
 * (TAE9810, 9811, 9812), Music Zone evaluation, the music automation's rings, beat log and start
 * wait stay behind the `import()` of `audio_lazy.ts`.
 * M20 raised it to 76 kB for local co-op (M20 contract §2.3), measured at 75.2 kB growth for the
 * sandbox and 73.1 kB for the demo (71.2 kB and 69.2 kB after streams A–D; the M15 tree was
 * already at 64.7 kB). M20's eager part is about 10 kB gzip: the generated protocol v5 codecs
 * (+1.0 kB) and generated Component types (+1.4 kB), the net client's guest seats and `{ player }`
 * options (+1.7 kB), the `localPlayers` Resource facade, the haptics `slot` routing, the recording
 * v2 types and parser branch, the ui Menu Owner routing and Player Colours, the `groupCamera` /
 * `groupCameraTarget` Components and the `groupFraming` Resource (+2.4 kB together), and the
 * engine's `game.localPlayers` facade, options with their TAE9029/TAE9030 texts, the per-slot
 * intent glue and `__toyart.localPlayers` (about 3.5 kB), plus the sandbox's co-op yard Plugin
 * and the demo's per-Player counters and pause-menu Leave (about 0.5 kB each). The Local Player
 * driver (`@toyart/input/local`), slot spawns, the Keep-in-Frame Rules, HUD panels, arrows,
 * badges, the lost-device prompts and the Room's guest-seat glue stay behind the one `import()` of
 * `local_coop_lazy.ts`. No existing eager code was moved for M20: the remaining engine eager parts
 * would save well under 1 kB, and the larger candidates (the account Screens' copy, net code used
 * only after a Room join) are refactors of `@toyart/net` and the engine left for a later
 * milestone.
 * M16 raised it to 80 kB for the Gameplay Kit's eager seams (M16 contract §2.3, §2.5), measured at
 * 78.7 kB growth for the sandbox and 76.3 kB for the demo (81.0 kB and 78.7 kB after streams A–E;
 * the M20 tree was at 75.2 kB and 73.1 kB). M16's eager part is about 3.3 kB gzip: the generated
 * protocol v6 codecs (+1.4 kB of `protocol.g.ts`), the `decal` Component definition and the lazy
 * decal hook, settings v3 with its migration and `renderer.resolutionScale`, the `gameLink`
 * Resource, `game.critical.walkable()` with the built-in `walkable` output decoder, the two new
 * Asset types and Asset Manifest v4, the ui value-control registry for menu left/right, and the
 * engine's fallback texts of the kit's Game errors. Three moves came first: the texts of the kit
 * prompts, dialogue, default Screens and settings Screen went from the eager engine String Tables
 * into the opt-in tables of `@toyart/engine/kit` and `/screens` (`packages/engine/strings/`), error
 * catalogs became tree-shakable (`defineErrors` and `errorTemplate` are marked free of side
 * effects, so the nav and control catalogs no longer ship eagerly), and the engine's connection
 * Screens moved behind `import()` (`connection_screen_views.ts`, loaded when the Room leaves
 * `offline`). The rest of the moves §2.3 lists (the automation members, net code used only after a
 * Room join) change synchronous APIs or `@toyart/net` itself and are left for a later milestone.
 * M18 kept it at 80 kB (M18 contract §2.3), measured at 77.9 kB growth for the sandbox and 75.5 kB
 * for the demo (93.2 kB and 90.8 kB after merging its streams). M18's eager part is about 10.5 kB
 * gzip (settings v4 appliers, the `game.platform`, `game.frameRate`, `game.profiler` and
 * `game.targetAssist` facades with their Systems, the touch glue, the theme's accessibility knobs,
 * the Simulation profiler rings, the device loss coordinator and the flash limiter). It fits
 * because the realtime message codec left the eager chunks: the codegen writes it into its own
 * module (`protocol_codec.g.ts`: the binary and JSON debug codecs and validators of every message,
 * about 16 kB gzip of eager growth), the transport loads it with `import()` when a socket opens,
 * and `toyartVite()` marks it free of side effects so `@toyart/net`'s re-export does not make it
 * eager. `protocol.g.ts` keeps the types, constants and the built-in descriptors with their payload
 * codecs.
 * M21 raised it to 90 kB (M21 contract §2.3, Implementation notes G and main session). Stream G first
 * set 88 kB, measured at 86.5 kB growth
 * for the sandbox and 83.7 kB for the demo; the rule was the next whole kB above the larger
 * growth plus 1 kB of headroom, because 82 kB was out of reach. After merging the M21 streams the
 * growth was 98.7 kB and 96.2 kB; `toyartVite()` then marked the re-exported, lazily used M21
 * modules free of side effects (86.7 kB and 84.1 kB), and stream G moved the Toy Figure graph
 * document, its mesh meta and the clip lengths behind the Toy Figure glue's `import()` (the graph
 * id is reserved eagerly and registers on the first `toyFigure`), the body of the
 * `animation.faceExpression` System behind its own `import()` (loaded the first Tick a face
 * exists), the Generation Cache code behind the session cache's first lookup and the load
 * report's recorder behind an automation-only `import()` (85.2 kB before the M21 runtime gaps
 * added the Loading Phases of the loading Screen, `game.generation.cache` with `?nocache` and
 * the session Generation Cache). What M21 keeps eager (about 9 kB gzip): the Quality rows with
 * `ultra`, Style Preset v3 (Lighting Moods, `expandMood`, their schema, the v2 → v3 migration and
 * the new style error texts), the `grassField`, `grassBender`, `contactShadow`, `shaftCard`,
 * `toyFigure` and `toyFigureFace` Component definitions, the Toy Figure Systems' shells and hooks,
 * the `toyFigureModels` Resource, the renderer facade's M21 members and their detached defaults,
 * the Loading Phase source and the session Generation Cache with its engine-version seam, plus
 * the import lists of the new lazy chunks. After the M21 review fixes the growth was 87.9 kB
 * (sandbox) and 85.3 kB (demo), 0.1 kB under 88 kB, so the cap is 90 kB: 2 kB of headroom.
 * 80 kB again in M24 (M24 contract §2.3, §5, ADR 0135): with waves 0–1 integrated and the F3
 * overlay rows lazy the growth was 89.5 kB (sandbox) and 86.9 kB (demo); the automation members
 * moved behind `automation/load_automation.ts` (82.1 kB and 79.5 kB) and the realtime client's
 * implementation behind `@toyart/net/realtime`, loaded by a deferred client in `@toyart/net`
 * (75.7 kB and 73.0 kB), under the 76 kB target, so Style resolution stayed eager. M24 also checks
 * that both lazy entries stay out of the eager chunks ({@link LAZY_ENTRY_MARKERS}).
 * M22 keeps 80 kB with a 78 kB target (M22 contract §2.3): at +78.7 kB (sandbox) and +76.6 kB
 * (demo) the Input Recording code moved behind `import()`, loaded by the input Plugin's load
 * (76.5 kB and 74.4 kB).
 */
export const ENTRY_GROWTH_CAP_BYTES = 80_000;

/** A problem when the eager chunks of `app` grew more than the cap since M05; null otherwise. */
export function growthProblem(app: string, eagerGzip: number): string | null {
  const base = M05_EAGER_GZIP_BYTES[app];
  if (base === undefined || eagerGzip - base <= ENTRY_GROWTH_CAP_BYTES) return null;
  return `${app}: eager chunks grew ${((eagerGzip - base) / 1000).toFixed(1)} kB since M05, ` +
    `over the ${
      ENTRY_GROWTH_CAP_BYTES / 1000
    } kB cap (move account UI or rarely used net code behind import(), M06 §16.4)`;
}

/** The growth line of one app, with a warning when it exceeds the budget. */
export function growthReport(app: string, eagerGzip: number): string {
  const base = M05_EAGER_GZIP_BYTES[app];
  const size = `${app}: ${(eagerGzip / 1000).toFixed(1)} kB`;
  if (base === undefined) return size;
  const growth = eagerGzip - base;
  const over = growth > ENTRY_GROWTH_BUDGET_BYTES
    ? ` (over the ${ENTRY_GROWTH_BUDGET_BYTES / 1000} kB M06 budget)`
    : "";
  return `${size}, ${growth >= 0 ? "+" : ""}${(growth / 1000).toFixed(1)} kB since M05${over}`;
}

/** Gzip size in bytes of the concatenated chunks. */
export async function gzipSize(codes: readonly string[]): Promise<number> {
  const stream = new Blob([...codes]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

/** Static imports of sibling chunks (`import{a as b}from"./x.js"`, `import"./x.js"`), never `import(`. */
const STATIC_IMPORT =
  /\bimport\s*(?:[{*][^;]*?from\s*|[\w$]+\s+from\s*)?["']\.\/([\w.-]+\.js)["']/g;

/**
 * Chunk file names `index.html` loads eagerly: its `<script src>` entries, its modulepreload links,
 * and every chunk those reach through static imports (`staticImportsOf` reads a chunk's imports).
 */
export function eagerChunks(
  html: string,
  staticImportsOf: (chunk: string) => readonly string[],
): Set<string> {
  const roots = [
    ...html.matchAll(/<script[^>]*\ssrc="[^"]*\/assets\/([^"]+\.js)"/g),
    ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="[^"]*\/assets\/([^"]+\.js)"/g),
    ...html.matchAll(/<link[^>]*href="[^"]*\/assets\/([^"]+\.js)"[^>]*rel="modulepreload"/g),
  ].map((m) => m[1]);
  const eager = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const chunk = queue.pop()!;
    if (eager.has(chunk)) continue;
    eager.add(chunk);
    queue.push(...staticImportsOf(chunk));
  }
  return eager;
}

/** The sibling chunks a chunk imports statically (dynamic `import()` excluded). */
export function staticImports(code: string): string[] {
  return [...code.matchAll(STATIC_IMPORT)].map((m) => m[1]);
}

/** Problems with where Rapier ended up: one chunk of its own, never loaded eagerly. */
export function rapierProblems(
  rapierChunks: readonly string[],
  eager: ReadonlySet<string>,
): string[] {
  if (rapierChunks.length === 0) return ["no chunk contains Rapier's inlined WASM"];
  const problems: string[] = [];
  if (rapierChunks.length > 1) problems.push(`Rapier is bundled twice: ${rapierChunks.join(", ")}`);
  for (const chunk of rapierChunks) {
    if (eager.has(chunk)) {
      problems.push(
        `${chunk}: Rapier is loaded eagerly (entry, modulepreload or a static import of one) instead of through its dynamic import`,
      );
    }
  }
  return problems;
}

/** Problems found in one bundle file. */
export function problemsIn(name: string, code: string): string[] {
  const problems: string[] = [];
  if (code.includes("import.meta.env")) {
    problems.push(`${name}: import.meta.env was not replaced, so the bundle counts as a dev build`);
  }
  if (/[{,]DEV:!0[,}]/.test(code)) problems.push(`${name}: env object says DEV:!0 (a dev build)`);
  if (/VITE_TOYART_AUTOMATION:\s*["'`]true["'`]/.test(code)) {
    problems.push(`${name}: VITE_TOYART_AUTOMATION is "true" (an automation build)`);
  }
  if (/VITE_TOYART_EDITOR["']?:\s*["'`]true["'`]/.test(code)) {
    problems.push(`${name}: VITE_TOYART_EDITOR is "true" (a build with the editor opt-in)`);
  }
  return problems;
}

/** The bytes of a file, or undefined when it does not exist. */
async function readIfExists(url: URL): Promise<Uint8Array | undefined> {
  try {
    return await Deno.readFile(url);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return undefined;
    throw error;
  }
}

/** Check one app's `dist/content` (M04 §17.5). */
async function checkContent(app: string, distDir: URL): Promise<string[]> {
  const contentDir = new URL("content/", distDir);
  const manifest = await readIfExists(new URL("assets.manifest.json", contentDir));
  const hasSource = await Deno.stat(new URL("source/", contentDir)).then(() => true, () => false);
  const problems = await contentProblems(
    manifest === undefined ? undefined : new TextDecoder().decode(manifest),
    (file) => readIfExists(new URL(file, contentDir)),
    hasSource,
  );
  return problems.map((problem) => `${app}: ${problem}`);
}

/** What {@link checkApp} found in one app's `dist`. */
export interface AppCheck {
  readonly problems: string[];
  readonly rapier: string[];
  readonly eagerGzip: number;
}

/**
 * Check one app's `dist` (default `<repo>/<app>/dist/`); returns its problems, the Rapier chunk
 * names and the eager gzip size.
 */
export async function checkApp(
  app: string,
  distDir: URL = new URL(`../../${app}/dist/`, import.meta.url),
): Promise<AppCheck> {
  const assetsDir = new URL("assets/", distDir);
  const problems: string[] = [];
  const codeOf = new Map<string, string>();
  const fileNames: string[] = [];
  let sawProductionEnv = false;
  const rapier: string[] = [];
  try {
    for await (const entry of Deno.readDir(assetsDir)) {
      if (entry.isFile) fileNames.push(entry.name);
      if (!entry.isFile || !entry.name.endsWith(".js")) continue;
      const code = await Deno.readTextFile(new URL(entry.name, assetsDir));
      codeOf.set(entry.name, code);
      problems.push(...problemsIn(`${app}: ${entry.name}`, code));
      problems.push(...forbiddenStringProblems(`${app}: ${entry.name}`, code));
      if (/[{,]DEV:!1[,}]/.test(code)) sawProductionEnv = true;
      if (isRapierChunk(code)) rapier.push(entry.name);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (codeOf.size === 0) {
    problems.push(`no bundle in ${app}/dist/assets (run \`deno task build\`)`);
    return { problems, rapier, eagerGzip: 0 };
  }
  if (!sawProductionEnv) problems.push(`${app}: no replaced env object with DEV:!1 found`);
  const html = await Deno.readTextFile(new URL("index.html", distDir));
  const eager = eagerChunks(html, (chunk) => staticImports(codeOf.get(chunk) ?? ""));
  problems.push(...rapierProblems(rapier, eager).map((problem) => `${app}: ${problem}`));
  problems.push(...addonProblems(codeOf, eager).map((problem) => `${app}: ${problem}`));
  problems.push(...lazyEntryProblems(codeOf, eager).map((problem) => `${app}: ${problem}`));
  problems.push(...devPanelChunkProblems(fileNames.sort()).map((problem) => `${app}: ${problem}`));
  problems.push(...editorProblems(codeOf, fileNames).map((problem) => `${app}: ${problem}`));
  problems.push(...studioFontAssetProblems(fileNames).map((problem) => `${app}: ${problem}`));
  problems.push(
    ...preactProblems(codeOf, eager, app === "apps/demo").map((problem) => `${app}: ${problem}`),
  );
  problems.push(...await checkContent(app, distDir));
  const eagerGzip = await gzipSize([...eager].sort().map((chunk) => codeOf.get(chunk) ?? ""));
  return { problems, rapier, eagerGzip };
}

async function main(): Promise<number> {
  const problems: string[] = [];
  const found: string[] = [];
  const sizes: string[] = [];
  for (const app of APPS) {
    const result = await checkApp(app);
    problems.push(...result.problems);
    found.push(`${app}: ${result.rapier.join(", ")}`);
    sizes.push(growthReport(app, result.eagerGzip));
    const growth = growthProblem(app, result.eagerGzip);
    if (growth !== null) problems.push(growth);
  }
  const overBudget = sizes.filter((line) => line.includes("over the"));
  if (overBudget.length > 0) {
    console.warn(`Entry chunk budget warning:\n- ${overBudget.join("\n- ")}`);
  }
  if (problems.length > 0) {
    console.error(`Production bundle check failed:\n- ${problems.join("\n- ")}`);
    return 1;
  }
  console.log(
    `Production bundle check passed: no dev tools (no dev panel chunk, no built-in Console Commands), no editor, ` +
      `no automation, automation and realtime entries lazy, Preact never eager, Rapier in its own lazily loaded ` +
      `chunk (${found.join("; ")}); glTF addons lazy; content files match their manifest. ` +
      `Eager chunks (gzip): ${sizes.join("; ")}.`,
  );
  return 0;
}

if (import.meta.main) Deno.exit(await main());
