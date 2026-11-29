/**
 * I9 (M05 contract §1): every `Intl` object and locale-sensitive string method in `@toyart/ui` gets
 * an explicit locale, because the implicit default differs between Deno and Chromium (§0.1). Scans
 * every TypeScript file of the package, tests included, so unit tests stay machine-independent.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const PACKAGE = new URL("../../", import.meta.url);
const SELF = new URL(import.meta.url).href;

/** Calls that would use the implicit default locale. */
const IMPLICIT_LOCALE: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "Intl constructor without arguments", pattern: /\bIntl\.\w+\(\s*\)/ },
  {
    name: "Intl constructor with an undefined locale",
    pattern: /\bIntl\.\w+\(\s*(undefined|\[\s*\])\s*[,)]/,
  },
  { name: "toLocale*() without a locale", pattern: /\.toLocale\w*\(\s*\)/ },
  { name: "localeCompare without a locale", pattern: /\.localeCompare\(\s*[^,()]+\)/ },
];

async function typeScriptFiles(directory: URL): Promise<URL[]> {
  const files: URL[] = [];
  for await (const entry of Deno.readDir(directory)) {
    if (entry.isDirectory) {
      files.push(...await typeScriptFiles(new URL(`${entry.name}/`, directory)));
    } else if (/\.tsx?$/.test(entry.name)) files.push(new URL(entry.name, directory));
  }
  return files;
}

Deno.test("no Intl call or toLocale* method in @toyart/ui relies on the default locale (I9)", async () => {
  const problems: string[] = [];
  const files = await typeScriptFiles(PACKAGE);
  for (const file of files) {
    if (file.href === SELF) continue;
    const lines = (await Deno.readTextFile(file)).split("\n");
    lines.forEach((line, index) => {
      for (const { name, pattern } of IMPLICIT_LOCALE) {
        if (pattern.test(line)) {
          problems.push(`${file.href.slice(PACKAGE.href.length)}:${index + 1} ${name}`);
        }
      }
    });
  }
  assertEquals(problems, []);
  assertEquals(files.length > 20, true, "the scan sees the package");
});

Deno.test("the patterns catch implicit locales", () => {
  const bad = [
    "new Intl.NumberFormat()",
    "new Intl.PluralRules(undefined, { type })",
    "new Intl.DateTimeFormat([], {})",
    "value.toLocaleString()",
    "text.toLocaleUpperCase()",
    "a.localeCompare(b)",
  ];
  const good = [
    "new Intl.NumberFormat(locale)",
    "new Intl.PluralRules(locale, { type })",
    "text.toLocaleUpperCase(locale)",
    "a.localeCompare(b, locale)",
  ];
  const caught = (line: string) => IMPLICIT_LOCALE.some(({ pattern }) => pattern.test(line));
  assertEquals(bad.filter((line) => !caught(line)), []);
  assertEquals(good.filter(caught), []);
});
