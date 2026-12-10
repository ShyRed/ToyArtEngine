/**
 * I15 (M05 contract §1, §9.3): the engine String Tables are valid, have the same keys and
 * arguments in `en` and `de`, name every non-character control and every engine Action, and hold
 * every `engine.*` key that engine code uses.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { defaultInputOptions } from "@toyart/input";
import {
  CONTROL_IDS,
  controlShape,
  isCharacterKey,
  isKeyControl,
} from "../glyphs/control_shapes.ts";
import { compareStringTables } from "./compare_tables.ts";
import { ENGINE_LAZY_STRING_TABLES, ENGINE_STRING_TABLES } from "./engine_strings.ts";
import { ENGINE_STRINGS_DE } from "./engine_strings_de.ts";
import { stringTableFormat } from "./string_table_format.ts";

const [EN] = ENGINE_STRING_TABLES;
const DE = ENGINE_STRINGS_DE;
/** Every engine table: the eager English one and the German one loaded on demand (M22 §2.3). */
const ALL_TABLES = [EN, DE];
const REPO = new URL("../../../../", import.meta.url);

/** Every key that must exist in both engine tables for the Glyphs (§9.3). */
function glyphKeys(): string[] {
  const keys = ["engine.glyph.full", "engine.glyph.unbound"];
  for (const id of CONTROL_IDS) {
    if (isCharacterKey(id) || id === "WASD") continue;
    if (isKeyControl(id)) keys.push(`engine.keycap.${id}`);
    else keys.push(`engine.control.${id}`);
  }
  for (let n = 1; n <= 4; n++) keys.push(`engine.control.numbered.${n}`);
  return keys;
}

/**
 * Keys written as a `data-toy-text`, `data-toy-label` or `data-toy-title` attribute value, such as
 * `setAttribute("data-toy-label", "engine.pause")`; these may have a single segment after `engine.`
 * (a plain `"engine.<name>"` literal is usually a System name, so only this form counts).
 */
const LOCALIZED_ATTRIBUTE_KEY =
  /["'`]data-toy-(?:text|label|title)["'`]\s*,\s*["'`](engine\.[A-Za-z0-9.-]+)["'`]/g;

/** Block comments and whole-line `//` comments. */
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

/**
 * String literals of the form "engine.<group>.<name>", and `engine.*` keys set as a localized
 * attribute, in the non-test sources under `directory`.
 */
async function engineKeysUsedIn(directory: string): Promise<Map<string, string[]>> {
  const used = new Map<string, string[]>();
  const use = (key: string, file: URL) => {
    const files = used.get(key) ?? [];
    files.push(file.href.slice(REPO.href.length));
    used.set(key, files);
  };
  const visit = async (url: URL) => {
    for await (const entry of Deno.readDir(url)) {
      if (entry.isDirectory) await visit(new URL(`${entry.name}/`, url));
      else if (/\.tsx?$/.test(entry.name) && !/_(test|bench)\.tsx?$/.test(entry.name)) {
        const file = new URL(entry.name, url);
        // Comments name keys in backticks without using them, so they are left out.
        const text = (await Deno.readTextFile(file)).replace(COMMENTS, "");
        for (
          const match of text.matchAll(/["'`](engine\.[a-z][A-Za-z0-9-]*\.[A-Za-z0-9.-]+)["'`]/g)
        ) {
          use(match[1], file);
        }
        for (const match of text.matchAll(LOCALIZED_ATTRIBUTE_KEY)) {
          use(match[1], file);
        }
      }
    }
  };
  await visit(new URL(directory, REPO));
  return used;
}

Deno.test("the engine tables are valid String Tables of en and de", () => {
  for (const table of ALL_TABLES) {
    loadDocument(stringTableFormat, table, { registry: null });
  }
  assertEquals(EN.locale, "en");
  assertEquals(DE.locale, "de");
});

Deno.test("only English is eager; German loads on demand (M22 §2.3)", async () => {
  assertEquals(ENGINE_STRING_TABLES.map((table) => table.locale), ["en"]);
  assertEquals(ENGINE_LAZY_STRING_TABLES.map((table) => table.locale), ["de"]);
  assertEquals(await ENGINE_LAZY_STRING_TABLES[0].load(), DE);
});

Deno.test("en and de have the same keys, arguments and complete plurals", () => {
  assertEquals(Object.keys(EN.strings).sort(), Object.keys(DE.strings).sort());
  assertEquals(compareStringTables(ALL_TABLES, "en"), {
    missing: [],
    incompletePlurals: [],
    mismatched: [],
  });
});

Deno.test("every non-character control id and the numbered style have an en and de name", () => {
  for (const key of glyphKeys()) {
    assert(Object.hasOwn(EN.strings, key), `en ${key}`);
    assert(Object.hasOwn(DE.strings, key), `de ${key}`);
  }
  assertEquals(EN.strings["engine.control.Gamepad.South"], "bottom face button");
  assertEquals(DE.strings["engine.control.Gamepad.South"], "untere Aktionstaste");
  assertEquals(DE.strings["engine.keycap.Space"], "Leertaste");
  assert(controlShape("WASD")?.kind === "cluster", "WASD is named by its keys' labels");
});

Deno.test("every engine Action and Axis has an engine.action name", () => {
  const names = [
    ...Object.keys(defaultInputOptions.actions),
    ...Object.keys(defaultInputOptions.axes),
  ];
  for (const name of names) {
    assert(Object.hasOwn(EN.strings, `engine.action.${name}`), name);
    assert(Object.hasOwn(DE.strings, `engine.action.${name}`), name);
  }
});

Deno.test("language names are endonyms in every engine table", () => {
  for (const table of ALL_TABLES) {
    assertEquals(table.strings["language.en"], "English");
    assertEquals(table.strings["language.de"], "Deutsch");
  }
});

/** The opt-in engine tables (M16 §2.3) that `@toyart/engine/kit` and `/screens` add, by locale. */
async function optInTables(): Promise<Record<string, Readonly<Record<string, string>>>> {
  const read = async (locale: string) =>
    JSON.parse(
      await Deno.readTextFile(new URL(`packages/engine/strings/${locale}.strings.json`, REPO)),
    ).strings;
  return { en: await read("en"), de: await read("de") };
}

/**
 * Code of the opt-in engine entries, whose keys may live in the opt-in tables, plus the UI case
 * states, which install the default Screens and open them by their Screen IDs.
 */
const OPT_IN_CODE = /^packages\/engine\/src\/((kit|screens)\/|automation\/ui_case_states\.ts$)/;

Deno.test("every engine.* key used in ui and engine code exists in en and de (I15)", async () => {
  // Every file of every key is checked, so the result does not depend on the directory order.
  const used = new Map(await engineKeysUsedIn("packages/ui/src/"));
  for (const [key, files] of await engineKeysUsedIn("packages/engine/src/")) {
    used.set(key, [...used.get(key) ?? [], ...files]);
  }
  const optIn = await optInTables();
  const has = (key: string, file: string, locale: "en" | "de") =>
    Object.hasOwn((locale === "en" ? EN : DE).strings, key) ||
    (OPT_IN_CODE.test(file) && Object.hasOwn(optIn[locale], key));
  const missing = [...used].flatMap(([key, files]) =>
    files.filter((file) => !has(key, file, "en") || !has(key, file, "de"))
      .map((file) => `${key} (${file})`)
  );
  assertEquals(missing, []);
  assert(used.has("engine.glyph.full"), "the scan sees the Glyph code");
  assert(used.has("engine.pause"), "the scan sees keys set as data-toy-label");
});
