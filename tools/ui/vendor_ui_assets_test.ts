/**
 * `deno task ui:vendor` (M22 contract §4.1-§4.3, §5.1, §5.2): the committed fonts, licences,
 * sprite and generated modules equal what the pinned packages produce; `--check` catches a
 * changed, missing or left-over file; icons off the 24 px grid, engine icons without their
 * header and names in two sources are refused (TAE9729).
 *
 * Needs --allow-read, --allow-run=deno (deno fmt) and `deno install` (node_modules/).
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { diffPlan, planUiAssets, REPOSITORY_ROOT } from "./vendor_ui_assets.ts";
import { parseFontsourceCss } from "./vendor_fonts.ts";
import { checkIconList, ENGINE_ICON_HEADER, parseIconSvg } from "./vendor_icons.ts";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { PLAYER_FONT_FILES } from "../../packages/ui/src/fonts/font_faces.g.ts";
import { STUDIO_FONT_FILES } from "../../packages/ui/src/fonts/studio_font_faces.g.ts";
import { FONT_FALLBACK_METRICS } from "../../packages/ui/src/fonts/font_metrics.g.ts";
import { ICON_NAMES } from "../../packages/ui/src/icons/icon_names.g.ts";

const plan = planUiAssets();

Deno.test("ui:vendor --check: the committed files equal a fresh run", async () => {
  assertEquals(await diffPlan(REPOSITORY_ROOT, await plan), []);
});

Deno.test("ui:vendor --check: a changed, missing or left-over file is reported", async () => {
  const { files, iconProblems } = await plan;
  const changed = files.map((file, i) =>
    i === 0 ? { path: file.path, bytes: new Uint8Array([1, 2, 3]) } : file
  );
  const withExtra = [...files, {
    path: "packages/ui/src/fonts/not_there.g.ts",
    bytes: new Uint8Array(),
  }];
  const sprite = files.findIndex(({ path }) => path.endsWith("toy-icons.svg"));
  const withoutSprite = files.filter((_, i) => i !== sprite);
  assertEquals(await diffPlan(REPOSITORY_ROOT, { files: changed, iconProblems }), [
    `${files[0].path} (differs)`,
  ]);
  assertEquals(await diffPlan(REPOSITORY_ROOT, { files: withExtra, iconProblems }), [
    "packages/ui/src/fonts/not_there.g.ts (missing)",
  ]);
  assertEquals(await diffPlan(REPOSITORY_ROOT, { files: withoutSprite, iconProblems }), [
    `${files[sprite].path} (left over)`,
  ]);
});

Deno.test("fonts: every family folder holds its OFL.txt and only WOFF2 weight-axis files", async () => {
  const { files } = await plan;
  const fonts = files.filter(({ path }) => path.startsWith("packages/ui/assets/fonts/"));
  for (const folder of ["nunito", "atkinson-hyperlegible-next", "inter", "jetbrains-mono"]) {
    const ofl = fonts.find(({ path }) => path === `packages/ui/assets/fonts/${folder}/OFL.txt`);
    assert(ofl !== undefined, folder);
    assertStringIncludes(new TextDecoder().decode(ofl.bytes), "SIL Open Font License");
  }
  for (const { path } of fonts) {
    assert(/\/OFL\.txt$|-wght-normal\.woff2$/.test(path), path);
  }
});

Deno.test("font_faces.g.ts: Player families only, Latin first and preloaded", () => {
  assertEquals([...new Set(PLAYER_FONT_FILES.map((f) => f.family))], [
    "Nunito",
    "Atkinson Hyperlegible Next",
  ]);
  assertEquals([...new Set(STUDIO_FONT_FILES.map((f) => f.family))], ["Inter", "JetBrains Mono"]);
  for (const file of [...PLAYER_FONT_FILES, ...STUDIO_FONT_FILES]) {
    assertEquals(file.preload, file.subset === "latin", `${file.family} ${file.subset}`);
    assert(/^\d+ \d+$/.test(file.weight), file.weight);
    assert(file.unicodeRange.startsWith("U+"), file.unicodeRange);
    assert(Deno.statSync(new URL(file.url)).size > 1000, file.url);
  }
  for (const files of [PLAYER_FONT_FILES, STUDIO_FONT_FILES]) {
    const families = new Set(files.map((f) => f.family));
    for (const family of families) {
      assertEquals(files.find((f) => f.family === family)?.subset, "latin", family);
    }
  }
  assertEquals(Object.keys(FONT_FALLBACK_METRICS).sort(), [
    "Atkinson Hyperlegible Next",
    "Inter",
    "JetBrains Mono",
    "Nunito",
  ]);
  assertEquals(FONT_FALLBACK_METRICS["JetBrains Mono"].fallback, "mono");
});

Deno.test("parseFontsourceCss: file, style, weight and unicode-range per rule", () => {
  const css = `/* x */
@font-face {
  font-family: 'Nunito Variable';
  font-style: normal;
  font-display: swap;
  font-weight: 200 1000;
  src: url(./files/nunito-latin-wght-normal.woff2) format('woff2-variations');
  unicode-range: U+0000-00FF,U+0131;
}`;
  assertEquals(parseFontsourceCss(css), [{
    file: "nunito-latin-wght-normal.woff2",
    style: "normal",
    weight: "200 1000",
    unicodeRange: "U+0000-00FF,U+0131",
  }]);
});

Deno.test("icons: the sprite has one symbol per name and carries both licence notices", async () => {
  const { files, iconProblems } = await plan;
  assertEquals(iconProblems, []);
  const sprite = new TextDecoder().decode(
    files.find(({ path }) => path.endsWith("toy-icons.svg"))!.bytes,
  );
  const ids = [...sprite.matchAll(/<symbol id="toy-icon-([a-z0-9-]+)" viewBox="0 0 24 24"/g)]
    .map((m) => m[1]);
  assertEquals(ids, [...ICON_NAMES]);
  assertEquals([...ICON_NAMES].sort(), [...ICON_NAMES]);
  assertStringIncludes(sprite, "ISC License");
  assertStringIncludes(sprite, "MIT License");
  for (const name of ["play", "check-circle", "history", "kit-brush", "level", "toy-figure"]) {
    assert(ICON_NAMES.includes(name as never), name);
  }
});

Deno.test("icons: engine icons start with their header and sit on the 24 px grid", async () => {
  const list = JSON.parse(
    await Deno.readTextFile(new URL("icons.json", import.meta.url)),
  ) as { engine: string[] };
  for (const name of list.engine) {
    const svg = await Deno.readTextFile(new URL(`engine_icons/${name}.svg`, import.meta.url));
    assertEquals(svg.split("\n")[0], ENGINE_ICON_HEADER, name);
    assertEquals(parseIconSvg(name, svg).problems, [], name);
  }
});

Deno.test("icons: off-grid icons, name clashes and bad names are refused", () => {
  const offGrid = '<svg viewBox="0 0 32 32" width="32" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M0 0h1"/></svg>';
  const problems = parseIconSvg("x", offGrid).problems;
  assertEquals(problems.length, 2, problems.join("\n"));
  assert(problems.some((p) => p.includes("viewBox")));
  assertEquals(
    checkIconList({ lucide: { play: "play", Bad_Name: "x", other: "play" }, engine: ["play"] }),
    [
      '"Bad_Name" is not a kebab-case icon name',
      '"play" is both a Lucide and an engine icon',
      'Lucide icon "play" is listed under two names',
    ],
  );
});

Deno.test("TAE9728 and TAE9729 messages list the files and problems", () => {
  const fonts = toolchainErrors.uiFontsOutOfDate({ files: ["a.woff2 (differs)"] });
  assertEquals(fonts.code, "TAE9728");
  assertStringIncludes(fonts.message, "a.woff2 (differs)");
  const icons = toolchainErrors.uiIconsOutOfDate({ problems: ["x is missing"] });
  assertEquals(icons.code, "TAE9729");
  assertStringIncludes(icons.message, "x is missing");
});
