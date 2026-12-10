/**
 * Validation of Workspace Layouts and the Workspace State (M22 §7.1): the first problem with its
 * JSON path, or null. A stored state with a problem is replaced by the defaults (TAE9615); an
 * Extension's layout with one is skipped (TAE9616).
 *
 * @module
 */

import { DOCK_SIDES } from "./workspace_layout.ts";

/** A problem: where (`docks.left.groups[0].share`) and what. */
export interface WorkspaceProblem {
  readonly path: string;
  readonly problem: string;
}

const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The first problem of a Workspace Layout value, or null. */
export function workspaceLayoutProblem(value: unknown, path = ""): WorkspaceProblem | null {
  const at = (key: string) => (path === "" ? key : `${path}.${key}`);
  if (!isRecord(value)) return { path: path || "(layout)", problem: "not an object" };
  if (typeof value.name !== "string" || !CAMEL_CASE.test(value.name)) {
    return { path: at("name"), problem: "not a camelCase name" };
  }
  if (typeof value.title !== "string" || value.title.trim() === "") {
    return { path: at("title"), problem: "missing title" };
  }
  if (value.hidden !== undefined && !isStringList(value.hidden)) {
    return { path: at("hidden"), problem: "not a list of panel names" };
  }
  if (!isRecord(value.docks)) return { path: at("docks"), problem: "not an object" };
  const seen = new Set<string>();
  const groupIds = new Set<string>();
  for (const side of DOCK_SIDES) {
    const dockPath = at(`docks.${side}`);
    const dock = value.docks[side];
    if (!isRecord(dock)) return { path: dockPath, problem: "missing dock" };
    if (typeof dock.size !== "number" || !Number.isFinite(dock.size) || dock.size <= 0) {
      return { path: `${dockPath}.size`, problem: "not a positive number" };
    }
    if (typeof dock.collapsed !== "boolean") {
      return { path: `${dockPath}.collapsed`, problem: "not a boolean" };
    }
    if (!Array.isArray(dock.groups)) return { path: `${dockPath}.groups`, problem: "not a list" };
    for (const [index, group] of dock.groups.entries()) {
      const groupPath = `${dockPath}.groups[${index}]`;
      if (!isRecord(group)) return { path: groupPath, problem: "not an object" };
      if (typeof group.id !== "string" || group.id === "" || groupIds.has(group.id)) {
        return { path: `${groupPath}.id`, problem: "missing or duplicate group id" };
      }
      groupIds.add(group.id);
      if (!isStringList(group.panels)) {
        return { path: `${groupPath}.panels`, problem: "not a list of panel names" };
      }
      for (const panel of group.panels) {
        if (seen.has(panel)) return { path: `${groupPath}.panels`, problem: `"${panel}" twice` };
        seen.add(panel);
      }
      if (
        group.active !== null &&
        (typeof group.active !== "string" || !group.panels.includes(group.active))
      ) {
        return { path: `${groupPath}.active`, problem: "not one of the group's panels" };
      }
      if (typeof group.share !== "number" || !(group.share > 0) || group.share > 1) {
        return { path: `${groupPath}.share`, problem: "not a share in (0, 1]" };
      }
    }
  }
  return null;
}

/** The first problem of a current-version Workspace State value, or null. */
export function workspaceStateProblem(value: unknown): WorkspaceProblem | null {
  if (!isRecord(value)) return { path: "(document)", problem: "not an object" };
  if (value.type !== "workspaceState") return { path: "type", problem: "not workspaceState" };
  if (value.formatVersion !== 1) return { path: "formatVersion", problem: "not 1" };
  if (typeof value.active !== "string" || value.active === "") {
    return { path: "active", problem: "missing layout name" };
  }
  if (!isRecord(value.layouts)) return { path: "layouts", problem: "not an object" };
  for (const [name, layout] of Object.entries(value.layouts)) {
    const problem = workspaceLayoutProblem(layout, `layouts.${name}`);
    if (problem !== null) return problem;
    if ((layout as { name: string }).name !== name) {
      return { path: `layouts.${name}.name`, problem: "differs from its key" };
    }
  }
  if (value.theme !== "dark" && value.theme !== "light" && value.theme !== "system") {
    return { path: "theme", problem: "not dark, light or system" };
  }
  if (!isStringList(value.collapsedSections)) {
    return { path: "collapsedSections", problem: "not a list of Component names" };
  }
  const assets = value.assets;
  if (!isRecord(assets) || (assets.view !== "grid" && assets.view !== "list")) {
    return { path: "assets.view", problem: "not grid or list" };
  }
  if (typeof assets.tile !== "number" || !Number.isFinite(assets.tile)) {
    return { path: "assets.tile", problem: "not a number" };
  }
  return null;
}
