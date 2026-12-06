/**
 * The Starter Templates are overlays on the base template (ADR 0106, M16 contract §20.1): each
 * `content/toyart-<starter>/` holds its `.template.config/` and exactly the overlay paths, and
 * `ToyArtEngine.Templates.csproj` packs every other file from `content/toyart-game/`. These tests
 * keep the folders, the pack's overlay list and the template identities in step.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const CONTENT = new URL("./content/", import.meta.url);
const BASE = "toyart-game";

/** The overlay paths: folders end in "/", the rest are files. */
export const OVERLAY_PATHS: readonly string[] = [
  "client/src/",
  "client/content/",
  "client/toyart.project.ts",
  "protocol/",
  "Server/Rules/",
  "Server/Generated/",
  "Server.Tests/",
  "README.md",
];

/** Folders a build or Client Sync writes into a template folder; never template source. */
const BUILD_OUTPUT = new Set(["bin", "obj", ".toyart", "node_modules", "dist"]);

/** Every template folder name under `content/` (the base first), by its `template.json`. */
function templateFolders(): string[] {
  const names: string[] = [];
  for (const entry of Deno.readDirSync(CONTENT)) {
    if (!entry.isDirectory) continue;
    try {
      Deno.statSync(new URL(`${entry.name}/.template.config/template.json`, CONTENT));
      names.push(entry.name);
    } catch {
      // not a template folder
    }
  }
  return names.sort((a, b) => a === BASE ? -1 : b === BASE ? 1 : a.localeCompare(b));
}

/** The starters: every template folder but the base. */
function starterFolders(): string[] {
  return templateFolders().filter((name) => name !== BASE);
}

/** Every file below `folder` (relative, "/"-separated), skipping build output. */
function filesBelow(folder: URL, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of Deno.readDirSync(folder)) {
    if (entry.isDirectory) {
      if (BUILD_OUTPUT.has(entry.name)) continue;
      files.push(...filesBelow(new URL(`${entry.name}/`, folder), `${prefix}${entry.name}/`));
    } else {
      files.push(`${prefix}${entry.name}`);
    }
  }
  return files;
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(Deno.readTextFileSync(new URL(path, CONTENT)));
}

function exists(path: string): boolean {
  try {
    Deno.statSync(new URL(path, CONTENT));
    return true;
  } catch {
    return false;
  }
}

/** `toyart-sidescroller` -> `Sidescroller` (the last part of the template identity). */
export function identitySuffix(shortName: string): string {
  const name = shortName.replace(/^toyart-/, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

Deno.test("there are the base template and the three starters", () => {
  assertEquals(templateFolders(), [
    "toyart-game",
    "toyart-openworld",
    "toyart-sidescroller",
    "toyart-topdown",
  ]);
});

Deno.test("each starter has every overlay path and nothing else outside .template.config/", () => {
  for (const starter of starterFolders()) {
    for (const path of OVERLAY_PATHS) {
      const url = new URL(`${starter}/${path}`, CONTENT);
      const isFolder = path.endsWith("/");
      let stat: Deno.FileInfo | undefined;
      try {
        stat = Deno.statSync(url);
      } catch {
        stat = undefined;
      }
      assert(stat !== undefined, `${starter} lacks the overlay path ${path}`);
      assertEquals(stat.isDirectory, isFolder, `${starter}/${path}: wrong kind`);
    }
    const strays = filesBelow(new URL(`${starter}/`, CONTENT)).filter((file) =>
      !file.startsWith(".template.config/") &&
      !OVERLAY_PATHS.some((path) => path.endsWith("/") ? file.startsWith(path) : file === path)
    );
    assertEquals(strays, [], `${starter} has files outside the overlay paths (ADR 0106)`);
  }
});

Deno.test("the template package packs the same overlay paths", () => {
  const project = Deno.readTextFileSync(
    new URL("./ToyArtEngine.Templates.csproj", import.meta.url),
  );
  const list = /<_StarterOverlayPaths>([\s\S]*?)<\/_StarterOverlayPaths>/.exec(project);
  assert(list !== null, "ToyArtEngine.Templates.csproj declares _StarterOverlayPaths");
  const packed = list[1].split(";").map((entry) => entry.trim()).filter((entry) => entry !== "")
    .map((entry) => entry.replace(`content/${BASE}/`, "").replace(/\*\*$/, ""));
  assertEquals(packed.sort(), [".template.config/", ...OVERLAY_PATHS].sort());
});

Deno.test("each starter's template.json matches the base but for its identity, names and text", () => {
  const base = readJson(`${BASE}/.template.config/template.json`);
  const baseHost = readJson(`${BASE}/.template.config/dotnetcli.host.json`);
  for (const starter of starterFolders()) {
    const config = readJson(`${starter}/.template.config/template.json`);
    assertEquals(config.shortName, starter);
    assertEquals(config.identity, `ToyArtEngine.Templates.${identitySuffix(starter)}`);
    assertEquals(config.sourceName, "ToyGame");
    for (const key of ["symbols", "sources", "primaryOutputs", "preferNameDirectory", "tags"]) {
      assertEquals(config[key], base[key], `${starter}: "${key}" differs from the base template`);
    }
    for (const key of ["name", "description"]) {
      assert(typeof config[key] === "string" && config[key] !== base[key], `${starter}: ${key}`);
    }
    assertEquals(readJson(`${starter}/.template.config/dotnetcli.host.json`), baseHost);
  }
});

Deno.test("each starter provides what the shared base files import and list", () => {
  const main = Deno.readTextFileSync(new URL(`${BASE}/client/main.ts`, CONTENT));
  const imports = [...main.matchAll(/from "\.\/([^"]+)"/g)].map((match) => `client/${match[1]}`);
  const solution = Deno.readTextFileSync(new URL(`${BASE}/ToyGame.slnx`, CONTENT));
  const projects = [...solution.matchAll(/Path="([^"]+)"/g)].map((match) => match[1]);
  assert(imports.length > 0 && projects.includes("Server.Tests/ToyGame.Server.Tests.csproj"));
  for (const template of templateFolders()) {
    for (const path of [...imports, ...projects]) {
      // A file under an overlay path comes from the template itself, any other from the base.
      const owner = OVERLAY_PATHS.some((overlay) => path.startsWith(overlay)) ? template : BASE;
      assert(exists(`${owner}/${path}`), `${template}: ${path} (shared by the base) is missing`);
    }
  }
});
