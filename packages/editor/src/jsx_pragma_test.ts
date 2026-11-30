/**
 * Every editor `.tsx` file names Preact as its JSX import source: a Game's Vite config (the demo's,
 * a generated Game's) compiles workspace `.tsx` with its own default otherwise (`react/jsx-runtime`,
 * which no Game has), and the build fails.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

async function* tsxFiles(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* tsxFiles(url);
    else if (entry.name.endsWith(".tsx")) yield url;
  }
}

Deno.test("every editor .tsx file starts with the Preact JSX pragma", async () => {
  const missing: string[] = [];
  for await (const file of tsxFiles(new URL("./", import.meta.url))) {
    const first = (await Deno.readTextFile(file)).split("\n", 1)[0];
    if (first !== "/** @jsxImportSource preact */") missing.push(file.pathname);
  }
  assertEquals(missing, []);
});
