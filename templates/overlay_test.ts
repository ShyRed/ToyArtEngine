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

/** Whether `path` (relative to a Game root) lies under an overlay path. */
function isOverlay(path: string): boolean {
  return OVERLAY_PATHS.some((overlay) =>
    overlay.endsWith("/") ? path.startsWith(overlay) : path === overlay
  );
}

/**
 * The files of the Game `dotnet new <template>` generates (relative to the Game root): the
 * template's overlay paths, every other file from the base.
 */
function gameFiles(template: string): Set<string> {
  const base = filesBelow(new URL(`${BASE}/`, CONTENT)).filter((file) =>
    !file.startsWith(".template.config/")
  );
  if (template === BASE) return new Set(base);
  const overlay = filesBelow(new URL(`${template}/`, CONTENT)).filter(isOverlay);
  return new Set([...base.filter((file) => !isOverlay(file)), ...overlay]);
}

/**
 * The base files every starter gets unchanged (not under an overlay path), with their text;
 * `client/tools/` is a copy of the engine's toolchain scripts, not Game guidance.
 */
function sharedTextFiles(): { path: string; text: string }[] {
  return filesBelow(new URL(`${BASE}/`, CONTENT))
    .filter((file) => !file.startsWith(".template.config/") && !isOverlay(file))
    .filter((file) => !file.startsWith("client/tools/"))
    .filter((file) => /\.(md|ts|tsx|cs|html)$/.test(file))
    .map((path) => ({ path, text: Deno.readTextFileSync(new URL(`${BASE}/${path}`, CONTENT)) }));
}

Deno.test("the shared base files name only files and Assets every generated Game has", () => {
  // AGENTS.md, CLAUDE.md and client/main.ts ship unchanged in every starter (ADR 0106), so what
  // they name must exist in each: a file in backticks, or a Level or Prefab Asset ID.
  const shared = sharedTextFiles();
  assert(shared.some((file) => file.path === "AGENTS.md"));
  for (const template of templateFolders()) {
    const files = gameFiles(template);
    const names = new Set([...files].map((file) => file.slice(file.lastIndexOf("/") + 1)));
    for (const { path, text } of shared) {
      for (const match of text.matchAll(/`([\w./-]+\.(?:ts|tsx|cs|csproj|json|slnx))`/g)) {
        const name = match[1];
        const found = name.includes("/")
          ? files.has(name) || files.has(`client/${name}`)
          : names.has(name);
        assert(found, `${template}: ${path} names \`${name}\`, which its Game lacks`);
      }
      for (const match of text.matchAll(/(?<![\w.*<-])(level|prefab)\.([a-z][\w-]*)(?![\w.-])/g)) {
        const document = `client/content/${match[1]}s/${match[2]}.${match[1]}.json`;
        assert(files.has(document), `${template}: ${path} names ${match[0]}, which its Game lacks`);
      }
    }
  }
});

Deno.test("each starter exports what the shared page and Program.cs use", () => {
  const main = Deno.readTextFileSync(new URL(`${BASE}/client/main.ts`, CONTENT));
  const imports = [...main.matchAll(/import\s*\{([^}]+)\}\s*from\s*"\.\/([^"]+)"/g)];
  assert(imports.length > 0);
  const program = Deno.readTextFileSync(new URL(`${BASE}/Server/Program.cs`, CONTENT));
  const usings = [...program.matchAll(/^using\s+(ToyGame\.[\w.]+);/gm)].map((match) => match[1]);
  assertEquals(usings, ["ToyGame.Server.Rules"]);
  assert(program.includes(".AddToyGameRules()"));
  for (const starter of starterFolders()) {
    for (const [, names, file] of imports) {
      const source = Deno.readTextFileSync(new URL(`${starter}/client/${file}`, CONTENT));
      for (const name of names.split(",").map((entry) => entry.trim()).filter(Boolean)) {
        assert(
          new RegExp(`export\\s+(?:const|function|class|let)\\s+${name}\\b`).test(source),
          `${starter}: client/${file} does not export ${name}, which the shared main.ts imports`,
        );
      }
    }
    const rules = [...Deno.readDirSync(new URL(`${starter}/Server/Rules/`, CONTENT))]
      .filter((entry) => entry.name.endsWith(".cs"))
      .map((entry) =>
        Deno.readTextFileSync(new URL(`${starter}/Server/Rules/${entry.name}`, CONTENT))
      );
    assert(
      rules.some((text) =>
        /namespace\s+ToyGame\.Server\.Rules\b/.test(text) &&
        /public\s+static\s+\S+\s+AddToyGameRules\s*\(\s*this\s/.test(text)
      ),
      `${starter}: Server/Rules/ lacks the extension method AddToyGameRules in ToyGame.Server.Rules`,
    );
  }
});

Deno.test("each starter's test project and GameContent.cs equal the base's", () => {
  // Server.Tests/ is an overlay path, but its project file (pinned test packages, the
  // ToyGame.ContentRoot metadata) and GameContent.cs must stay the same in every template.
  for (const file of ["Server.Tests/ToyGame.Server.Tests.csproj", "Server.Tests/GameContent.cs"]) {
    const base = Deno.readTextFileSync(new URL(`${BASE}/${file}`, CONTENT));
    for (const starter of starterFolders()) {
      assertEquals(
        Deno.readTextFileSync(new URL(`${starter}/${file}`, CONTENT)),
        base,
        `${starter}/${file} differs from the base template's`,
      );
    }
  }
});

Deno.test("AGENTS.md's Engine upgrade names every project that references the engine version", () => {
  const agents = Deno.readTextFileSync(new URL(`${BASE}/AGENTS.md`, CONTENT));
  const section = agents.slice(agents.indexOf("## Engine upgrade"));
  assert(section.startsWith("## Engine upgrade"));
  for (const template of templateFolders()) {
    for (const file of gameFiles(template)) {
      if (!file.endsWith(".csproj")) continue;
      const owner = isOverlay(file) ? template : BASE;
      const text = Deno.readTextFileSync(new URL(`${owner}/${file}`, CONTENT));
      if (!text.includes("TOYART_ENGINE_VERSION")) continue;
      assert(section.includes(`\`${file}\``), `AGENTS.md's Engine upgrade omits ${file}`);
      for (
        const match of text.matchAll(
          /Include="(ToyArtEngine[\w.]*)"\s+Version="TOYART_ENGINE_VERSION"/g,
        )
      ) {
        assert(section.includes(match[1]), `AGENTS.md's Engine upgrade omits ${match[1]}`);
      }
    }
  }
});
