/**
 * The Project Definition hot update (M08 §18, EDT-26), Deno/Vite side: in the dev server the
 * module that calls `defineProject({ ... })` accepts HMR for itself and hands the new definition
 * to the engine (`globalThis.__toyartHot?.projectChanged(project)`), which swaps System functions,
 * Behavior schemas and Level Scripts in place at the next Frame boundary. Editing a Behavior file
 * the Project Definition imports re-runs it and the definition, not the page, so unsaved editor
 * edits survive. Modules not reachable from the Project Definition keep Vite's default.
 *
 * @module
 */

import type { Plugin } from "vite";

/** A `defineProject(` call (not the engine's own `function defineProject(`). */
const DEFINE_PROJECT_CALL = /(?<!function\s+)\bdefineProject\(\s*\{/;

/** The code appended to the Project Definition module in dev (plain JS: it runs after the transform). */
export const PROJECT_HMR_FOOTER = `
if (import.meta.hot) {
  import.meta.hot.accept((next) => {
    if (next === undefined) return;
    const isProject = (value) =>
      typeof value === "object" && value !== null &&
      typeof value.name === "string" && typeof value.projectUrl === "string";
    const project = isProject(next.default) ? next.default : Object.values(next).find(isProject);
    globalThis.__toyartHot?.projectChanged(project);
  });
}
`;

/** True for a module of the Game's own code that defines its Project (not engine sources, not deps). */
export function isProjectDefinitionModule(id: string, code: string): boolean {
  const path = id.split("?")[0].replaceAll("\\", "/");
  if (!/\.[cm]?[jt]sx?$/.test(path)) return false;
  if (path.includes("/node_modules/") || path.startsWith("\0")) return false;
  if (path.includes("/packages/engine/") || path.includes("/@toyart/engine/")) return false;
  // Comments mention `defineProject({ ... })` in docs; only a call in code counts.
  const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  return DEFINE_PROJECT_CALL.test(withoutComments);
}

/** Appends the HMR footer to a Project Definition module; other modules are left alone (null). */
export function transformProjectModule(code: string, id: string): string | null {
  if (!isProjectDefinitionModule(id, code)) return null;
  return code + PROJECT_HMR_FOOTER;
}

/** The dev-only plugin `toyartVite()` adds: the Project Definition module accepts HMR. */
export function toyartProjectHmrPlugin(): Plugin {
  return {
    name: "toyart-project-hmr",
    apply: "serve",
    enforce: "post",
    transform(code: string, id: string) {
      const transformed = transformProjectModule(code, id);
      return transformed === null ? null : { code: transformed, map: null };
    },
  };
}
