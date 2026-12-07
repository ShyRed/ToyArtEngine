/**
 * Flash sources (A11Y-09; M18 contract §13.7): every full-screen flash the engine or the Gameplay
 * Kit produces goes through `renderer.flash`, so the Flash Limiter sees it. A source scan of
 * `packages/render/src/` and `packages/engine/` (the Gameplay Kit lives in `engine/src/kit/`):
 *
 * - the flash uniforms `flashColor` / `flashAlpha` are written only by `backend/flash/` (the post
 *   graph declares them in `post_uniforms.ts` and mixes them in `grade_stage.ts`);
 * - no other source builds a full-screen element (`inset: 0`, `position: fixed`, `100vw`/`100vh`),
 *   apart from the allow-listed transparent Overlay root;
 * - only the Game handle takes the Overlay's full-screen `fade` layer, which `level_fade.ts` drives
 *   with the dark `--toy-fade` colour (a fade, not a flash).
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const PACKAGES = new URL("../../", import.meta.url);

/** One rule: `pattern` may only appear in files whose package path starts with an allowed one. */
interface FlashSourceRule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly allowed: readonly string[];
}

const RULES: readonly FlashSourceRule[] = [
  {
    name: "flash uniform",
    pattern: /\bflash(?:Alpha|Color)\b/,
    allowed: [
      "render/src/backend/flash/",
      "render/src/backend/post/post_uniforms.ts",
      "render/src/backend/post/grade_stage.ts",
    ],
  },
  {
    name: "full-screen element",
    pattern: /\binset\s*:\s*0\s*[;"'`]|position\s*:\s*fixed\b|\b100v[wh]\b/,
    // The Overlay root: transparent, `pointer-events: none`, holds the ui layers.
    allowed: ["engine/src/browser_game_handle.ts"],
  },
  {
    name: "fade layer",
    pattern: /\blayer\(\s*["']fade["']\s*\)/,
    // Handed to createLevelFade (engine/src/glue/level_fade.ts): a dark fade, never a flash.
    allowed: ["engine/src/browser_game_handle.ts"],
  },
];

/** The scanned sources, as package paths (`render/src/...`, `engine/...`). */
async function sourceFiles(dir: URL, prefix: string): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const path = prefix + entry.name;
    if (entry.isDirectory) {
      if (entry.name === "testdata" || entry.name === "vendor" || entry.name === "generated") {
        continue;
      }
      files.push(...await sourceFiles(new URL(entry.name + "/", dir), path + "/"));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith("_test.ts") && !entry.name.includes(".e2e.")
    ) {
      files.push(path);
    }
  }
  return files;
}

/** Source without comments (line and block), so docs may name what code must not do. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** `rule` offenders in `text` of `path`. */
function offends(rule: FlashSourceRule, path: string, text: string): boolean {
  return rule.pattern.test(text) && !rule.allowed.some((allowed) => path.startsWith(allowed));
}

Deno.test("flash sources: full-screen flashes go through renderer.flash only", async () => {
  const files = [
    ...await sourceFiles(new URL("render/src/", PACKAGES), "render/src/"),
    ...await sourceFiles(new URL("engine/", PACKAGES), "engine/"),
  ];
  const offenders: string[] = [];
  for (const path of files) {
    const text = code(await Deno.readTextFile(new URL(path, PACKAGES)));
    for (const rule of RULES) {
      if (offends(rule, path, text)) offenders.push(`${path}: ${rule.name}`);
    }
  }
  assertEquals(offenders, []);
});

Deno.test("flash sources: the scan catches each kind of full-screen write", () => {
  const samples: readonly [string, string][] = [
    ["engine/src/kit/combat/hit_flash.ts", "uniforms.flashAlpha.value = 1;"],
    ["render/src/backend/post/bloom_stage.ts", "u.flashColor.value.set(1, 1, 1);"],
    ["engine/src/kit/combat/hit_flash.ts", 'el.style.cssText = "position:absolute;inset:0;";'],
    ["engine/src/kit/combat/hit_flash.ts", "const css = `.flash { position: fixed; }`;"],
    ["engine/src/kit/combat/hit_flash.ts", 'el.style.width = "100vw";'],
    ["engine/src/kit/combat/hit_flash.ts", 'const layer = ui.layer("fade");'],
  ];
  for (const [path, sample] of samples) {
    assertEquals(RULES.some((rule) => offends(rule, path, code(sample))), true, sample);
  }
  // Comments and allowed files are fine.
  assertEquals(RULES.some((rule) => offends(rule, "engine/src/a.ts", code("// inset: 0;"))), false);
  assertEquals(
    RULES.some((rule) =>
      offends(rule, "render/src/backend/flash/flash_frame.ts", "u.flashAlpha.value = 0;")
    ),
    false,
  );
});
