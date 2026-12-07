/**
 * No template's Content Folder names the template's `sourceName` (`ToyGame`): `dotnet new` replaces
 * it with the Game's name in every file, so a Data Document that contains it changes on
 * generation, no longer matches its hash in the committed Asset Manifest, and the Game's
 * production build (`dotnet publish`) refuses the content with TAE7105.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const TEMPLATES = new URL("../../templates/content/", import.meta.url);

/** The template folders under `templates/content/`, sorted. */
async function templateNames(): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of Deno.readDir(TEMPLATES)) {
    if (entry.isDirectory) names.push(entry.name);
  }
  return names.sort();
}

/** Every file under `folder`, depth first. */
async function* filesUnder(folder: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(folder)) {
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, folder);
    if (entry.isDirectory) yield* filesUnder(url);
    else if (entry.isFile) yield url;
  }
}

/** The `sourceName` of a template's `.template.config/template.json`. */
async function sourceNameOf(template: string): Promise<string> {
  const config = await Deno.readTextFile(
    new URL(`${template}/.template.config/template.json`, TEMPLATES),
  );
  return (JSON.parse(config) as { sourceName: string }).sourceName;
}

Deno.test("template Content Folders never contain the template's sourceName", async () => {
  const offenders: string[] = [];
  for (const template of await templateNames()) {
    const sourceName = (await sourceNameOf(template)).toLowerCase();
    const content = new URL(`${template}/client/content/`, TEMPLATES);
    for await (const file of filesUnder(content)) {
      const text = new TextDecoder().decode(await Deno.readFile(file));
      if (text.toLowerCase().includes(sourceName)) {
        offenders.push(`${template}: ${file.href.slice(content.href.length)}`);
      }
    }
  }
  assertEquals(
    offenders,
    [],
    "dotnet new rewrites these files; reword them so they do not name the template",
  );
});
