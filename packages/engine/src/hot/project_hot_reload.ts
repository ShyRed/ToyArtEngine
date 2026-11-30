/**
 * Behavior hot reload, engine side (M08 §18, EDT-26). In dev builds `toyartVite()` makes the
 * Project Definition module accept HMR and call `globalThis.__toyartHot?.projectChanged(project)`
 * with the new definition. The engine queues it and applies it at the next Frame boundary (never
 * inside a Tick): `registry.hotReplace(project.plugins)` swaps System functions and Behavior
 * schemas in place, and the Project's Level Scripts get their new functions. The World, the Edit
 * State, the Selection and the undo history are untouched; listeners (the editor's Problems panel)
 * get the report.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Plugin } from "@toyart/core";
import type { ProjectDefinition } from "../project.ts";
import type { HotLevelScripts } from "./hot_level_scripts.ts";

/** The report of one hot replace (the shape of core's `HotReplaceReport`, M08 §18). */
export interface HotReplaceReportLike {
  /** Plugins whose Systems were replaced. */
  readonly plugins: readonly string[];
  /** Components whose schema changed: fields added (filled with defaults) and removed (reported). */
  readonly components: readonly {
    readonly name: string;
    readonly added: readonly string[];
    readonly removed: readonly string[];
  }[];
  /** Plugins, Components or Level Scripts that could not be replaced (a reload is needed). */
  readonly skipped: readonly string[];
}

/** The part of the Registry the bridge calls (core's `Registry.hotReplace`, dev builds only). */
export interface HotReplaceTarget {
  hotReplace?(plugins: readonly Plugin[]): HotReplaceReportLike;
}

/** The global the Vite transform calls. */
export interface ToyartHotGlobal {
  projectChanged(project: unknown): void;
}

/** One Game's hot reload bridge. */
export interface ProjectHotReload extends ToyartHotGlobal {
  /** Applies a queued Project Definition now; the Frame loop calls it after each Frame. */
  applyPending(): HotReplaceReportLike | null;
  /** Called with every report; returns the unsubscribe. */
  onHotReplace(listener: (report: HotReplaceReportLike) => void): () => void;
}

const log = getLogger("engine");

/** True for a value shaped like a Project Definition. */
function isProjectDefinition(value: unknown): value is ProjectDefinition {
  return typeof value === "object" && value !== null &&
    typeof (value as { name?: unknown }).name === "string" &&
    typeof (value as { projectUrl?: unknown }).projectUrl === "string";
}

/**
 * Creates the bridge of one Game: its registry (core's `Registry`, read as a
 * {@link HotReplaceTarget}) and the Game's hot Level Scripts.
 */
export function createProjectHotReload(
  registryObject: object,
  levelScripts: HotLevelScripts,
): ProjectHotReload {
  const registry = registryObject as HotReplaceTarget;
  const listeners = new Set<(report: HotReplaceReportLike) => void>();
  let pending: ProjectDefinition | null = null;

  const apply = (project: ProjectDefinition): HotReplaceReportLike => {
    const scripts = levelScripts.update(project.levelScripts);
    let core: HotReplaceReportLike = { plugins: [], components: [], skipped: [] };
    if (typeof registry.hotReplace === "function") {
      core = registry.hotReplace(project.plugins ?? []);
    } else {
      core = { ...core, skipped: ["plugins: this registry cannot hot replace (reload the page)"] };
    }
    return { ...core, skipped: [...core.skipped, ...scripts.skipped] };
  };

  return {
    projectChanged(project) {
      if (!isProjectDefinition(project)) {
        log.warn("A hot update of the Project Definition carried no project; reload the page.");
        return;
      }
      pending = project; // a newer update before the next Frame replaces the older one
    },
    applyPending() {
      const project = pending;
      if (project === null) return null;
      pending = null;
      let report: HotReplaceReportLike;
      try {
        report = apply(project);
      } catch (error) {
        log.error(
          isToyArtError(error)
            ? error
            : `The hot reload of the Project Definition failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
        );
        return null;
      }
      log.info(
        `Hot reload: ${report.plugins.length} Plugin(s) replaced, ${report.components.length} Component(s) changed` +
          (report.skipped.length > 0 ? `; skipped: ${report.skipped.join("; ")}` : ""),
      );
      for (const listener of [...listeners]) listener(report);
      return report;
    },
    onHotReplace(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The window property the Vite transform calls. */
export interface HotGlobals {
  __toyartHot?: ToyartHotGlobal;
}

/** Installs `bridge` as `globalThis.__toyartHot`; the returned uninstall removes it if still ours. */
export function installToyartHot(target: HotGlobals, bridge: ToyartHotGlobal): () => void {
  target.__toyartHot = bridge;
  return () => {
    if (target.__toyartHot === bridge) delete target.__toyartHot;
  };
}
