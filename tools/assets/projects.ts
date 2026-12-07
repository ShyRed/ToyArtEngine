/**
 * Project discovery for the tools (M04 §11.1): `findProjects` imports every
 * `apps/<app>/toyart.project.ts` and every template client's (the base `toyart-game`, M07 §6.4, and
 * the Starter Templates, M16 §20.1), or the one folder given with `--project <dir>`, takes its single
 * exported Project Definition (TAE9012 when there is none or more than one) and returns them sorted
 * by name. Used by `assets:import`, `tools/schemas.ts` and `tools/catalog.ts --project`.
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

/** Where the templates live: each `<template>/client/` with a toyart.project.ts is a Project. */
export const TEMPLATES_FOLDER = "templates/content/";

/**
 * The app folders under `root/apps/` that hold a toyart.project.ts, sorted, then the template
 * clients under `root/templates/content/` that hold one, sorted (their committed content is
 * imported and checked like an app's).
 */
async function repositoryProjectModules(root: URL): Promise<URL[]> {
  return [...await appProjectModules(root), ...await templateProjectModules(root)];
}

/** `templates/content/<template>/client/toyart.project.ts` of every template, sorted. */
async function templateProjectModules(root: URL): Promise<URL[]> {
  const templates = new URL(TEMPLATES_FOLDER, root);
  const modules: URL[] = [];
  try {
    for await (const entry of Deno.readDir(templates)) {
      if (!entry.isDirectory) continue;
      const moduleUrl = new URL(`${entry.name}/client/${PROJECT_MODULE}`, templates);
      if (await isFile(moduleUrl)) modules.push(moduleUrl);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return modules.sort((a, b) => a.href < b.href ? -1 : 1);
}

/** True for a Project Definition module inside a template folder. */
function isTemplateProject(moduleUrl: URL): boolean {
  return moduleUrl.href.includes(`/${TEMPLATES_FOLDER}`);
}

/**
 * How tool output names a Project: its name, plus the template folder for a template client
 * (`toygame (toyart-topdown)`), since every template's Project is named "toygame".
 */
export function projectLabel(project: FoundProject): string {
  if (!isTemplateProject(project.moduleUrl)) return project.definition.name;
  const template = project.moduleUrl.href.split(`/${TEMPLATES_FOLDER}`)[1].split("/")[0];
  return `${project.definition.name} (${template})`;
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
  // Every template keeps the name "toygame" (it becomes the Game's name, like the server's
  // ToyArt:Project:Id), so only the other Projects must have unique names.
  const names = new Set<string>();
  for (const project of projects) {
    if (isTemplateProject(project.moduleUrl)) continue;
    if (names.has(project.definition.name)) {
      throw engineErrors.invalidProject({
        project: project.definition.name,
        reason: "two Projects declare this name",
      });
    }
    names.add(project.definition.name);
  }
  return projects.sort((a, b) =>
    a.definition.name !== b.definition.name
      ? a.definition.name < b.definition.name ? -1 : 1
      : a.moduleUrl.href < b.moduleUrl.href
      ? -1
      : 1
  );
}
