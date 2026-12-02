/**
 * The engine catalog (DEV-14, M04 §9.3): a read-only walk of a Game's registry into one
 * `engineCatalog` document, so agents read every Plugin, Component, System, Resource, event,
 * Behavior, Generator, Action, document format, asset type and error code without running anything.
 *
 * Deterministic: everything sorted by name (Systems by phase, then order), no dates or paths.
 *
 * @module
 */

import {
  ASSET_EXTENSIONS,
  ASSET_ID_PREFIX,
  ASSET_TYPES,
  type DocumentEnvelope,
} from "@toyart/assets";
import { PHASES, type Plugin, type RegisteredSystem } from "@toyart/core";
import type { Binding } from "@toyart/input";
import type { GeneratorOutputKind, RecipeOrigin } from "@toyart/procgen";
import type { HeadlessGame } from "../game.ts";
import { ERROR_CATALOGS, type ErrorCatalog } from "./error_catalogs.ts";

/** The `engineCatalog` document (v2: M11 added `recipes` and `generators[].output`). */
export interface EngineCatalogDocument extends DocumentEnvelope {
  readonly type: "engineCatalog";
  readonly formatVersion: 2;
  readonly plugins: readonly { name: string; doc: string; dependsOn: readonly string[] }[];
  readonly components: readonly {
    name: string;
    formerNames: readonly string[];
    plugin: string;
    doc: string;
    visual: boolean;
    authored: boolean;
    persist: boolean;
    version: number;
    behavior: boolean;
    schema: string /* "components/<name>.schema.json" */;
  }[];
  readonly systems: readonly {
    name: string;
    plugin: string;
    phase: string;
    order: number;
    after: readonly string[];
    before: readonly string[];
    doc: string;
  }[];
  readonly resources: readonly { name: string; plugin: string; doc: string }[];
  readonly events: readonly {
    name: string;
    plugin: string;
    doc: string;
    fields: Record<string, unknown>;
  }[];
  readonly behaviors: readonly { name: string; plugin: string; doc: string }[];
  readonly generators: readonly {
    name: string;
    version: number;
    doc: string;
    /** What run() returns: "mesh", "points" or "data". */
    output: GeneratorOutputKind;
    params: Record<string, unknown>;
  }[];
  /** Recipes and Generator Presets (M11 §14.3): shipped, plus the Project's in a project catalog. */
  readonly recipes: readonly {
    name: string;
    doc: string;
    tags: readonly string[];
    generator: string | null;
    generatorVersion: number | null;
    steps: number;
    origin: RecipeOrigin;
  }[];
  readonly actions: readonly {
    name: string;
    kind: "button" | "axis" | "axis2";
    bindings: readonly string[];
  }[];
  readonly documentFormats: readonly {
    type: string;
    formatVersion: number;
    fileSuffix: string;
    assetType: string | null;
    schema: string | null;
    migrations: readonly string[];
  }[];
  readonly assetTypes: readonly { type: string; idPrefix: string; extensions: readonly string[] }[];
  readonly errors: readonly { code: string; title: string; level: string; package: string }[];
}

/** The generated schema file of each engine document format (schemas/, M04 §9.1). */
const FORMAT_SCHEMAS: Readonly<Record<string, string>> = {
  level: "level.schema.json",
  prefab: "prefab.schema.json",
  worldDump: "world-dump.schema.json",
  assetManifest: "asset-manifest.schema.json",
  assetSidecar: "asset-sidecar.schema.json",
  animationGraph: "animation-graph.schema.json",
  recipe: "recipe.schema.json",
};

/** Ascending order of `name` by UTF-16 code units. */
function byName<T extends { readonly name: string }>(a: T, b: T): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/** A JSON-safe deep copy (field definitions are plain JSON values). */
function jsonCopy(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value ?? {}));
}

/** Text form of a Binding ("KeyE", or the composite as compact JSON). */
function bindingText(binding: Binding): string {
  return typeof binding === "string" ? binding : JSON.stringify(binding);
}

/** What the runtime objects behind the registry views carry beyond the view types (read-only). */
interface PluginRow {
  readonly name: string;
  readonly doc: string;
  readonly plugin?: Plugin;
}
interface SystemRow extends RegisteredSystem {
  readonly after?: readonly string[];
  readonly before?: readonly string[];
}
interface InputOptionsRow {
  readonly options?: {
    readonly actions: readonly { readonly name: string; readonly bindings: readonly Binding[] }[];
    readonly axes: readonly {
      readonly name: string;
      readonly dimension: "1d" | "2d";
      readonly bindings: readonly Binding[];
    }[];
  };
}

/** Systems in printSystems() order with their 1-based position inside their phase. */
function systemRows(systems: readonly RegisteredSystem[]): EngineCatalogDocument["systems"] {
  const rows: EngineCatalogDocument["systems"][number][] = [];
  for (const phase of PHASES) {
    let order = 0;
    for (const system of systems as readonly SystemRow[]) {
      if (system.phase !== phase) continue;
      order++;
      rows.push({
        name: system.name,
        plugin: system.plugin,
        phase,
        order,
        after: [...(system.after ?? [])],
        before: [...(system.before ?? [])],
        doc: system.doc ?? "",
      });
    }
  }
  return rows;
}

/** Options of {@link buildEngineCatalog}. */
export interface EngineCatalogOptions {
  /**
   * Error catalogs of packages outside the engine's static import graph, listed with the engine's:
   * the catalog tool passes the editor's TAE96xx catalog (M08 §20), which the engine only loads
   * through a dynamic import.
   */
  readonly errorCatalogs?: readonly ErrorCatalog[];
}

/** The engine catalog of `game` (engine Plugins plus the Game's own). Read-only. */
export function buildEngineCatalog(
  game: HeadlessGame,
  options: EngineCatalogOptions = {},
): EngineCatalogDocument {
  const registry = game.registry;
  const formats = game.assets.formats.list();
  const input = (game.input as unknown as InputOptionsRow).options;
  const dataSuffixes = formats.filter((format) => format.assetType === "data")
    .map((format) => format.fileSuffix).sort();
  return {
    type: "engineCatalog",
    formatVersion: 2,
    plugins: (registry.plugins() as readonly PluginRow[]).map((row) => ({
      name: row.name,
      doc: row.doc,
      dependsOn: (row.plugin?.plugins ?? []).map((plugin) => plugin.name).sort(),
    })).sort(byName),
    components: registry.components().map((component) => ({
      name: component.name,
      formerNames: [...component.formerNames].sort(),
      plugin: component.plugin,
      doc: component.doc,
      visual: component.visual,
      authored: component.authored,
      persist: component.persist,
      version: component.version,
      behavior: component.behavior,
      schema: `components/${component.name}.schema.json`,
    })).sort(byName),
    systems: systemRows(registry.systems()),
    resources: registry.resources().map(({ name, plugin, doc }) => ({ name, plugin, doc }))
      .sort(byName),
    events: registry.events().map((event) => ({
      name: event.name,
      plugin: event.plugin,
      doc: event.doc,
      fields: jsonCopy(event.fields),
    })).sort(byName),
    behaviors: registry.behaviors().map((behavior) => ({
      name: behavior.name,
      plugin: behavior.plugin,
      doc: registry.component(behavior.name)?.doc ?? "",
    })).sort(byName),
    generators: game.generators.list().map(({ name, version, doc, output }) => ({
      name,
      version,
      doc,
      output,
      params: jsonCopy(game.generators.get(name).params),
    })),
    recipes: game.world.resource("recipes").list().map((recipe) => ({
      name: recipe.name,
      doc: recipe.doc,
      tags: [...recipe.tags],
      generator: recipe.generator,
      generatorVersion: recipe.generatorVersion,
      steps: recipe.steps,
      origin: recipe.origin,
    })),
    actions: [
      ...(input?.actions ?? []).map((action) => ({
        name: action.name,
        kind: "button" as const,
        bindings: action.bindings.map(bindingText),
      })),
      ...(input?.axes ?? []).map((axis) => ({
        name: axis.name,
        kind: axis.dimension === "2d" ? "axis2" as const : "axis" as const,
        bindings: axis.bindings.map(bindingText),
      })),
    ].sort(byName),
    documentFormats: formats.map((format) => ({
      type: format.type,
      formatVersion: format.formatVersion,
      fileSuffix: format.fileSuffix,
      assetType: format.assetType ?? null,
      schema: FORMAT_SCHEMAS[format.type] ?? null,
      migrations: format.migrations.map((migration) => migration.doc),
    })),
    assetTypes: ASSET_TYPES.map((type) => ({
      type,
      idPrefix: ASSET_ID_PREFIX[type],
      extensions: type === "data" ? dataSuffixes : [...ASSET_EXTENSIONS[type]],
    })).sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0)),
    errors: [...ERROR_CATALOGS, ...(options.errorCatalogs ?? [])].flatMap(({ pkg, templates }) =>
      Object.values(templates).map((template) => ({
        code: template.code,
        title: template.title,
        level: template.level,
        package: pkg,
      }))
    ).sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)),
  };
}
