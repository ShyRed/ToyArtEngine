/**
 * Every error catalog: unique codes, each inside its package's range, and docs/errors.md in sync
 * (one `## <code> <title>` heading with an anchor per code, and a code for every heading). Retired
 * codes keep their heading, marked "retired" (M04 §15: TAE9007 and TAE9010 moved to world as
 * TAE7309 and TAE7310), and no catalog may define them again.
 *
 * Needs --allow-read (docs/errors.md).
 *
 * @module
 */

import { assert, assertEquals, assertMatch } from "@std/assert";
import type { ErrorTemplate } from "@toyart/core";
import { coreErrors, isToyArtError } from "@toyart/core";
import { coreErrorTemplates } from "../../core/src/errors/core_errors.ts";
import { animationErrorTemplates } from "../../animation/src/animation_errors.ts";
import { audioErrorTemplates } from "../../audio/src/audio_errors.ts";
import { audioRuntimeErrorTemplates } from "../../audio/src/audio_runtime_errors.ts";
import { assetsErrorTemplates } from "../../assets/src/assets_errors.ts";
import { audioImportErrorTemplates } from "../../assets/src/audio_import_errors.ts";
import { worldErrorTemplates } from "../../world/src/world_errors.ts";
import { ERROR_CATALOGS } from "./catalog/error_catalogs.ts";
import { inputErrorTemplates } from "../../input/src/input_errors.ts";
import { physicsErrorTemplates } from "../../physics/src/physics_errors.ts";
import { procgenErrorTemplates } from "../../procgen/src/procgen_errors.ts";
import { renderErrorTemplates } from "../../render/src/render_errors.ts";
import { styleErrorTemplates } from "../../style/src/style_errors.ts";
import { engineErrorTemplates } from "./engine_errors.ts";
import { editorGateErrorTemplates } from "./editor/editor_gate_errors.ts";
import { editorErrorTemplates } from "../../editor/src/editor_errors.ts";
import { uiErrorTemplates } from "../../ui/src/ui_errors.ts";
import { netErrorTemplates } from "../../net/src/net_errors.ts";
import { realtimeErrorTemplates } from "../../net/src/realtime/realtime_errors.ts";
import { codegenErrorTemplates } from "../../protocol/src/protocol_errors.ts";
import { toolchainErrorTemplates } from "../../../tools/toolchain/toolchain_errors.ts";
import { kitErrorTemplates } from "./kit/kit_errors.ts";
import { navErrorTemplates } from "../../world/src/nav/nav_errors.ts";
import { decalErrorTemplates } from "../../render/src/decals/decal_errors.ts";
import { controlErrorTemplates } from "../../ui/src/widgets/control_errors.ts";
import { deviceLossErrorTemplates } from "../../render/src/backend/device_loss/device_loss_errors.ts";
import { qualityStepErrorTemplates } from "../../render/src/backend/quality/quality_step_errors.ts";
import { visualFidelityErrorTemplates } from "../../render/src/visual_fidelity_errors.ts";
import { touchErrorTemplates } from "../../input/src/touch/touch_errors.ts";
import { toggleActionsErrorTemplates } from "../../input/src/toggle_actions_errors.ts";
import { colorVisionErrorTemplates } from "../../style/src/accessibility/color_vision_errors.ts";
import { platformErrorTemplates } from "./platform/platform_errors.ts";
import { frameRateErrorTemplates } from "./frame_rate/frame_rate_errors.ts";
import { targetAssistErrorTemplates } from "./touch/target_assist_errors.ts";
import { gameSpeedErrorTemplates } from "./settings/game_speed_errors.ts";
import { settleErrorTemplates } from "./work/settle_errors.ts";
import { figureErrorTemplates } from "./figures/figure_errors.ts";
import { uiAssetErrorTemplates } from "../../ui/src/ui_asset_errors.ts";

/** Package -> its catalog and the code prefix its codes must start with. */
const CATALOGS: readonly {
  readonly pkg: string;
  readonly prefix: RegExp;
  readonly templates: Record<string, ErrorTemplate<never>>;
}[] = [
  { pkg: "core", prefix: /^TAE1[0-3]\d\d$/, templates: coreErrorTemplates },
  { pkg: "render", prefix: /^TAE2\d{3}$/, templates: renderErrorTemplates },
  { pkg: "input", prefix: /^TAE3\d{3}$/, templates: inputErrorTemplates },
  { pkg: "style", prefix: /^TAE4\d{3}$/, templates: styleErrorTemplates },
  { pkg: "animation", prefix: /^TAE5\d{3}$/, templates: animationErrorTemplates },
  { pkg: "physics", prefix: /^TAE6\d{3}$/, templates: physicsErrorTemplates },
  // M04 §15: 70xx registry, 71xx import tool, 72xx documents (in assets with the document model,
  // see the implementation note there), 73xx Levels, 74xx Prefabs, 75xx Chunk Keys.
  { pkg: "assets", prefix: /^TAE7[0-2]\d\d$/, templates: assetsErrorTemplates },
  { pkg: "world", prefix: /^TAE7[3-5]\d\d$/, templates: worldErrorTemplates },
  // M06 §15: TAE80xx-84xx belong to the TS net client; 85xx-89xx are C# server codes (below).
  { pkg: "net", prefix: /^TAE80\d\d$/, templates: netErrorTemplates },
  // M09 §13: TAE81xx is the realtime client and replication (82xx is the protocol codegen's).
  { pkg: "net", prefix: /^TAE81\d\d$/, templates: realtimeErrorTemplates },
  // ADR 0055: TAE94xx-95xx belong to ui (96xx is the editor's; M07 gave 97xx to the
  // tooling, below); engine keeps 90xx-93xx.
  { pkg: "engine", prefix: /^TAE9[0-3]\d\d$/, templates: engineErrorTemplates },
  { pkg: "ui", prefix: /^TAE9[45]\d\d$/, templates: uiErrorTemplates },
  // M08 §20: the editor codes the engine raises before the editor loads (TAE9601, TAE9611).
  { pkg: "editor", prefix: /^TAE96(01|11)$/, templates: editorGateErrorTemplates },
  // M14 §18, ADR 0095: TAE98xx belongs to audio.
  { pkg: "audio", prefix: /^TAE98\d\d$/, templates: audioErrorTemplates },
];

/**
 * Catalogs outside `ERROR_CATALOGS`: the editor's own TAE96xx (M08 §20; the engine loads the
 * editor only through a dynamic import, so the catalog tool adds it to the engine catalog),
 * procgen's TAE79xx (M11 §2, loaded with the generation code, added the same way), the audio
 * errors only the lazy runtime raises and the audio import errors (M14, added the same way) and the
 * tooling range TAE97xx of `tools/toolchain/` (M07 §8), raised by the Deno tools and, with the
 * same titles, by the `ToyArtEngine.Client` MSBuild targets.
 */
const TOOL_CATALOGS: readonly {
  readonly pkg: string;
  readonly prefix: RegExp;
  readonly templates: Record<string, { code: string; title: string; level: string }>;
}[] = [
  { pkg: "editor/catalog", prefix: /^TAE96\d\d$/, templates: editorErrorTemplates },
  // ADR 0038: TAE79xx belongs to procgen (the M04 world catalog keeps 7000-7899). M11 §2: the
  // catalog loads with the generation code, so the catalog tool adds it like the editor's.
  { pkg: "procgen", prefix: /^TAE79\d{2}$/, templates: procgenErrorTemplates },
  // M14: TAE9803, TAE9805, TAE9807 and TAE9808 (M15 adds TAE9810-TAE9812) load with
  // `@toyart/audio/runtime`, and the audio
  // import errors (TAE7111..TAE7115, M15 adds TAE7115) only with the importer; the catalog tool adds both.
  { pkg: "audio", prefix: /^TAE98\d\d$/, templates: audioRuntimeErrorTemplates },
  { pkg: "assets", prefix: /^TAE711[1-5]$/, templates: audioImportErrorTemplates },
  { pkg: "tools/toolchain", prefix: /^TAE97\d\d$/, templates: toolchainErrorTemplates },
  // M09 §13, M10 §15.1: the protocol codegens' TAE8201 and TAE8202 (`@toyart/protocol`).
  { pkg: "protocol/codegen", prefix: /^TAE82\d\d$/, templates: codegenErrorTemplates },
  // M16 §2.3, §22: catalogs of opt-in or tree-shaken code, kept out of the eager catalogs so a Game
  // that never uses them does not ship their text; the catalog tool adds them like the editor's.
  { pkg: "engine/kit", prefix: /^TAE90[34]\d$/, templates: kitErrorTemplates },
  { pkg: "world/nav", prefix: /^TAE76\d\d$/, templates: navErrorTemplates },
  { pkg: "render/decals", prefix: /^TAE2\d{3}$/, templates: decalErrorTemplates },
  { pkg: "ui/controls", prefix: /^TAE94\d\d$/, templates: controlErrorTemplates },
  // M18 §2.3, §18: the M18 runtime codes live in catalogs next to the code that raises them, so
  // the eager bundle carries only the text of codes that eager code raises.
  { pkg: "render/deviceLoss", prefix: /^TAE20\d\d$/, templates: deviceLossErrorTemplates },
  { pkg: "render/quality", prefix: /^TAE20\d\d$/, templates: qualityStepErrorTemplates },
  // M21 §19: the lazy backend's codes (TAE2021-TAE2025).
  { pkg: "render/m21", prefix: /^TAE202\d$/, templates: visualFidelityErrorTemplates },
  { pkg: "input/touch", prefix: /^TAE30\d\d$/, templates: touchErrorTemplates },
  { pkg: "input/toggleActions", prefix: /^TAE30\d\d$/, templates: toggleActionsErrorTemplates },
  { pkg: "style/colorVision", prefix: /^TAE40\d\d$/, templates: colorVisionErrorTemplates },
  { pkg: "engine/platform", prefix: /^TAE90[45]\d$/, templates: platformErrorTemplates },
  { pkg: "engine/frameRate", prefix: /^TAE904\d$/, templates: frameRateErrorTemplates },
  { pkg: "engine/targetAssist", prefix: /^TAE904\d$/, templates: targetAssistErrorTemplates },
  { pkg: "engine/gameSpeed", prefix: /^TAE904\d$/, templates: gameSpeedErrorTemplates },
  // M24 §10: the settle errors of TestWorld.settle() and the e2e settle helpers.
  { pkg: "engine/settle", prefix: /^TAE905[12]$/, templates: settleErrorTemplates },
  // M22 §20: the font and icon codes of @toyart/ui and the Toy Figure portrait code.
  { pkg: "ui/assets", prefix: /^TAE202[67]$/, templates: uiAssetErrorTemplates },
  { pkg: "engine/figures", prefix: /^TAE9053$/, templates: figureErrorTemplates },
];

const allTemplates = [...CATALOGS, ...TOOL_CATALOGS].flatMap(({ pkg, templates }) =>
  Object.entries(templates).map(([key, template]) => ({ pkg, key, template }))
);

/** Retired codes (M04, M12): their docs heading stays, marked "retired", and no catalog defines them. */
const RETIRED: readonly { readonly code: string; readonly title: string }[] = [
  { code: "TAE9007", title: "Level request replaced (retired)" },
  { code: "TAE9010", title: "Level request before the Simulation exists (retired)" },
  // M12 §5.1: `settings.recipe` is supported (Level format v4); format problems are TAE7312.
  { code: "TAE7304", title: "Level Recipe not supported (retired)" },
];

/**
 * The C# server's codes (TAE85xx-89xx, M06 §15): constants of `ToyArtErrorCodes`, whose own test
 * (`ErrorCodeDocsTests.cs`) checks their titles. Here they only have to own their headings.
 */
async function serverCodes(): Promise<string[]> {
  const source = await Deno.readTextFile(
    new URL(
      "../../../server/src/ToyArtEngine.Server/Diagnostics/ToyArtErrorCodes.cs",
      import.meta.url,
    ),
  );
  return [...source.matchAll(/= "(TAE8[5-9]\d\d)";/g)].map((m) => m[1]);
}

Deno.test("the engine catalog lists exactly the catalogs this test checks", () => {
  assertEquals(
    ERROR_CATALOGS.map(({ pkg }) => pkg).sort(),
    CATALOGS.map(({ pkg }) => pkg).sort(),
  );
});

Deno.test("retired codes are defined by no catalog", () => {
  const codes = new Set<string>(allTemplates.map(({ template }) => template.code));
  for (const { code } of RETIRED) assert(!codes.has(code), code);
});

Deno.test("error codes are unique across every catalog", () => {
  const codes = allTemplates.map(({ template }) => template.code);
  const duplicates = codes.filter((code, i) => codes.indexOf(code) !== i);
  assertEquals(duplicates, []);
});

Deno.test("every code is TAE plus 4 digits inside its package's range", () => {
  for (const { pkg, prefix, templates } of [...CATALOGS, ...TOOL_CATALOGS]) {
    for (const [key, template] of Object.entries(templates)) {
      assertMatch(template.code, prefix, `${pkg}.${key}: ${template.code}`);
      assert(template.title.length > 0, `${template.code} has a title`);
      assert(template.level === "error" || template.level === "warn", template.code);
    }
  }
});

Deno.test("docs/errors.md has exactly one heading and anchor per code, and no other codes", async () => {
  const docs = await Deno.readTextFile(new URL("../../../docs/errors.md", import.meta.url));
  const headings = [...docs.matchAll(/^## (TAE\d{4}) (.+)$/gm)].map((m) => ({
    code: m[1],
    title: m[2].trim(),
  }));
  const server = new Set(await serverCodes());
  assert(server.size > 0, "ToyArtErrorCodes.cs lists the server codes");
  const expected = [
    ...allTemplates.map(({ template }) => ({ code: template.code, title: template.title })),
    ...RETIRED,
  ];
  assertEquals(
    headings.filter(({ code }) => !server.has(code)).sort((a, b) => a.code.localeCompare(b.code)),
    [...expected].sort((a, b) => a.code.localeCompare(b.code)),
  );
  assertEquals(
    headings.filter(({ code }) => server.has(code)).map(({ code }) => code).sort(),
    [...server].sort(),
  );
  for (const { code } of [...expected, ...[...server].map((code) => ({ code }))]) {
    assert(docs.includes(`<a id="${code.toLowerCase()}"></a>`), `anchor for ${code}`);
  }
});

Deno.test("every TAE97xx code of the Client targets is in the tooling catalog with its title", async () => {
  const targets = await Deno.readTextFile(
    new URL(
      "../../../server/src/ToyArtEngine.Client/buildTransitive/ToyArtEngine.Client.targets",
      import.meta.url,
    ),
  );
  const raised = [...targets.matchAll(/Code="(TAE97\d\d)"\s+Text="([^:"]+):/g)];
  assertEquals(raised.length, [...targets.matchAll(/Code="TAE97/g)].length, "Code then Text");
  assert(raised.length > 0, "the targets raise TAE97xx codes");
  const titles = new Map<string, string>(
    Object.values(toolchainErrorTemplates).map((template) => [template.code, template.title]),
  );
  for (const [, code, title] of raised) assertEquals(title, titles.get(code), code);
});

Deno.test("factories build ToyArtErrors whose docs link points at the anchor", () => {
  const error = coreErrors.unknownSystem({ name: "hello.mvoe", candidates: ["hello.move"] });
  assert(isToyArtError(error, "TAE1113"));
  assertEquals(error.docs, "docs/errors.md#tae1113");
});
