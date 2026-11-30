/**
 * Project discovery for the tools (M04 §11.1): `findProjects` imports every
 * `apps/<app>/toyart.project.ts` and the `toyart-game` template client's (M07 §6.4), or the one folder
 * given with `--project <dir>`, takes its single exported Project Definition (TAE9012 when there is
 * none or more than one) and returns them sorted by name. Used by `assets:import`, `tools/schemas.ts`
 * and `tools/catalog.ts --project`.
 *
 * @module
 */

import { projectContentUrl, type ProjectDefinition } from "@toyart/engine";
import { engineErrors } from "../../packages/engine/src/engine_errors.ts";

/** File name of a Project Definition module. */
export const PROJECT_MODULE = "toyart.project.ts";

/** The repository root (this file lives in tools/assets/). */
export const REPOSITORY_ROOT: URL = new URL("../../", import.meta.url);

/** A found Project: its definition, module URL and content folder (a file: URL ending in "/"). */
export interface FoundProject {
  readonly definition: ProjectDefinition;
  readonly moduleUrl: URL;
  readonly contentRoot: URL;
}

/** Options of {@link findProjects}. */
export interface FindProjectsOptions {
  /** One project folder (relative to the working directory, or absolute); default: every Project. */
  readonly project?: string;
  /** Repository root holding `apps/` and `templates/` (default: this repository). */
  readonly root?: URL;
}

/** The value of `--project <dir>` (or `--project=<dir>`) in `args`, if any. */
export function projectArgument(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--project") return args[i + 1];
    if (args[i].startsWith("--project=")) return args[i].slice("--project=".length);
  }
  return undefined;
}

/** A file: URL of a folder path (absolute, or relative to the working directory), ending in "/". */
export function directoryUrl(path: string): URL {
  const normalized = path.replaceAll("\\", "/").replace(/\/?$/, "/");
  if (/^[A-Za-z]:\//.test(normalized)) return new URL(`file:///${normalized}`);
  if (normalized.startsWith("/")) return new URL(`file://${normalized}`);
  const cwd = Deno.cwd().replaceAll("\\", "/").replace(/\/?$/, "/");
  const base = /^[A-Za-z]:\//.test(cwd) ? `file:///${cwd}` : `file://${cwd}`;
  return new URL(normalized, base);
}

/** True for values that look like a Project Definition (frozen, string name and projectUrl). */
function isProjectDefinition(value: unknown): value is ProjectDefinition {
  if (typeof value !== "object" || value === null || !Object.isFrozen(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.name === "string" && typeof candidate.projectUrl === "string";
}

/** Imports one toyart.project.ts and returns its single Project Definition (TAE9012 otherwise). */
export async function loadProjectModule(moduleUrl: URL): Promise<FoundProject> {
  try {
    await Deno.stat(moduleUrl);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
    throw engineErrors.invalidProject({
      project: moduleUrl.href,
      reason: `the folder has no ${PROJECT_MODULE}`,
    });
  }
  const exports: Record<string, unknown> = await import(moduleUrl.href);
  const definitions = Object.values(exports).filter(isProjectDefinition);
  if (definitions.length !== 1) {
    throw engineErrors.invalidProject({
      project: moduleUrl.href,
      reason:
        `${PROJECT_MODULE} must export exactly one ProjectDefinition (found ${definitions.length})`,
    });
  }
  const definition = definitions[0];
  return { definition, moduleUrl, contentRoot: projectContentUrl(definition) };
}

/**
 * Project folders outside `apps/` (relative to the repository root): the `toyart-game` template's
 * client (M07 §6.4), so its committed content is imported and checked like an app's.
 */
export const TEMPLATE_PROJECT_FOLDERS: readonly string[] = [
  "templates/content/toyart-game/client/",
];

/**
 * The app folders under `root/apps/` that hold a toyart.project.ts, sorted, then the template
 * Project folders that hold one.
 */
async function repositoryProjectModules(root: URL): Promise<URL[]> {
  const modules = await appProjectModules(root);
  for (const folder of TEMPLATE_PROJECT_FOLDERS) {
    const moduleUrl = new URL(`${folder}${PROJECT_MODULE}`, root);
    if (await isFile(moduleUrl)) modules.push(moduleUrl);
  }
  return modules;
}

/** True when `url` names an existing file. */
async function isFile(url: URL): Promise<boolean> {
  try {
    return (await Deno.stat(url)).isFile;
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
    return false;
  }
}

/** The app folders under `root/apps/` that hold a toyart.project.ts, sorted. */
async function appProjectModules(root: URL): Promise<URL[]> {
  const apps = new URL("apps/", root);
  const modules: URL[] = [];
  for await (const entry of Deno.readDir(apps)) {
    if (!entry.isDirectory) continue;
    const moduleUrl = new URL(`${entry.name}/${PROJECT_MODULE}`, apps);
    try {
      if ((await Deno.stat(moduleUrl)).isFile) modules.push(moduleUrl);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
  }
  return modules.sort((a, b) => a.href < b.href ? -1 : 1);
}

/** Every Project of the repository (or the one `--project` names), sorted by name. */
export async function findProjects(options: FindProjectsOptions = {}): Promise<FoundProject[]> {
  const modules = options.project !== undefined
    ? [new URL(PROJECT_MODULE, directoryUrl(options.project))]
    : await repositoryProjectModules(options.root ?? REPOSITORY_ROOT);
  const projects: FoundProject[] = [];
  for (const moduleUrl of modules) projects.push(await loadProjectModule(moduleUrl));
  const names = new Set<string>();
  for (const project of projects) {
    if (names.has(project.definition.name)) {
      throw engineErrors.invalidProject({
        project: project.definition.name,
        reason: "two Projects declare this name",
      });
    }
    names.add(project.definition.name);
  }
  return projects.sort((a, b) => a.definition.name < b.definition.name ? -1 : 1);
}
