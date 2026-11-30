/**
 * Behavior hot reload, core part (M08 §18, EDT-26): replace registered Plugins by name with new
 * definitions of the same shape. System functions are swapped in place; Component schemas, docs
 * and defaults are replaced. Anything structural (a Plugin, System, Component, Resource or event
 * added or removed, a System's phase, queries, reads or ordering changed) is skipped: the schedule
 * and the queries were resolved once, so such changes need a reload.
 *
 * Dev builds only (TAE1115). The World's data is not touched here: `Simulation.hotReplace` fills
 * added fields with their defaults afterwards.
 *
 * @module
 */

import type { ComponentDefinition } from "../ecs/component.ts";
import type { Fields } from "../ecs/schema.ts";
import { createData } from "../ecs/field_values.ts";
import type { ComponentName } from "../ecs/type_maps.ts";
import type { World } from "../ecs/world.ts";
import { coreErrors } from "../errors/core_errors.ts";
import type { AnySystemDefinition, Plugin } from "./plugin.ts";
import type { Registry } from "./registry.ts";
import type { SystemFunction } from "./system.ts";

/** What {@link Registry.hotReplace} changed and what it could not. */
export interface HotReplaceReport {
  /** Plugins whose Systems were replaced. */
  readonly plugins: readonly string[];
  /** Components whose schema changed: fields added (filled with defaults) and removed (kept in data, reported). */
  readonly components: readonly {
    readonly name: string;
    readonly added: readonly string[];
    readonly removed: readonly string[];
  }[];
  /** Plugins or Components that could not be replaced (new names need a reload), with reasons. */
  readonly skipped: readonly string[];
}

/** One schema change of the report. */
type ComponentChange = HotReplaceReport["components"][number];

/**
 * The work behind `Registry.hotReplace`, with the build flag passed in so tests can check
 * TAE1115. `plugins` and their `plugins` are visited depth-first; Plugin objects that are already
 * registered (the engine's own) are left alone.
 */
export function hotReplaceRegistry(
  registry: Registry,
  plugins: readonly Plugin[],
  devBuild: boolean,
): HotReplaceReport {
  if (!devBuild) throw coreErrors.hotReplaceOutsideDev({ method: "hotReplace()" });
  const replaced: string[] = [];
  const components: ComponentChange[] = [];
  const skipped: string[] = [];
  for (const plugin of flattenPlugins(plugins)) {
    const record = registry.pluginRecord(plugin.name);
    if (record === undefined) {
      skipped.push(`Plugin "${plugin.name}": new Plugin; reload the page to add it`);
      continue;
    }
    if (record.plugin === plugin) continue;
    const reason = structuralChange(record.plugin, plugin);
    if (reason !== null) {
      skipped.push(`Plugin "${plugin.name}": ${reason}; reload the page`);
      continue;
    }
    for (const [key, system] of systemEntries(plugin)) {
      const systemRecord = registry.systemRecord(`${plugin.name}.${key}`);
      if (systemRecord !== undefined) systemRecord.run = definitionOf(system).run;
    }
    for (const definition of componentDefinitions(plugin)) {
      const change = replaceComponent(registry, definition);
      if (change !== null) components.push(change);
    }
    registry.replacePluginDefinition(plugin.name, plugin);
    replaced.push(plugin.name);
  }
  return { plugins: replaced, components, skipped };
}

/**
 * Dotted paths of every field, descending into `object` fields ("look.color"). Used to report
 * added and removed fields.
 */
export function fieldPaths(fields: Fields, prefix = ""): readonly string[] {
  const paths: string[] = [];
  for (const [key, definition] of Object.entries(fields)) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (definition.kind === "object") paths.push(...fieldPaths(definition.fields, path));
    else paths.push(path);
  }
  return paths;
}

/** Swaps one Component's schema when it changed; returns the change or null. */
function replaceComponent(
  registry: Registry,
  definition: ComponentDefinition,
): ComponentChange | null {
  const existing = registry.component(definition.name);
  if (existing === undefined) return null;
  const fieldsChanged = JSON.stringify(existing.fields) !== JSON.stringify(definition.fields);
  if (!fieldsChanged && existing.doc === definition.doc) return null;
  registry.replaceComponentDefinition(definition);
  if (!fieldsChanged) return null;
  const before = new Set(fieldPaths(existing.fields));
  const after = new Set(fieldPaths(definition.fields));
  return {
    name: definition.name,
    added: [...after].filter((path) => !before.has(path)),
    removed: [...before].filter((path) => !after.has(path)),
  };
}

/** Why `next` cannot replace `current` in place, or null when it can. */
function structuralChange(current: Plugin, next: Plugin): string | null {
  const names = (definitions: readonly { readonly name: string }[]) =>
    definitions.map((definition) => definition.name).join(",");
  if (names(componentDefinitions(current)) !== names(componentDefinitions(next))) {
    return "Components or Behaviors were added, removed or renamed";
  }
  if (names(current.resources) !== names(next.resources)) {
    return "Resources were added, removed or renamed";
  }
  if (names(current.events) !== names(next.events)) return "events were added, removed or renamed";
  if (systemShape(current) !== systemShape(next)) {
    return "Systems were added or removed, or changed phase, queries, reads or ordering";
  }
  return null;
}

/** A comparable text of everything about a Plugin's Systems except their functions. */
function systemShape(plugin: Plugin): string {
  return JSON.stringify(
    systemEntries(plugin).map(([key, system]) => {
      const definition = definitionOf(system);
      return [
        key,
        definition.phase ?? "tick",
        definition.queries ?? {},
        definition.reads ?? [],
        definition.after ?? [],
        definition.before ?? [],
        definition.labels ?? [],
      ];
    }),
  );
}

/** The Plugin's own Systems, then each Behavior's (registration order). */
function systemEntries(plugin: Plugin): [string, SystemFunction | AnySystemDefinition][] {
  const entries = Object.entries(plugin.systems ?? {});
  for (const behavior of plugin.behaviors ?? []) {
    entries.push(...Object.entries(behavior.systems ?? {}));
  }
  return entries;
}

/** The Plugin's Components, then its Behaviors' Components. */
function componentDefinitions(plugin: Plugin): readonly ComponentDefinition[] {
  return [
    ...(plugin.components ?? []),
    ...(plugin.behaviors ?? []).map((behavior) => behavior.component),
  ];
}

/** A bare function is a `tick` System without declarations. */
function definitionOf(system: SystemFunction | AnySystemDefinition): AnySystemDefinition {
  return typeof system === "function"
    ? { kind: "system", phase: "tick", run: system as AnySystemDefinition["run"] }
    : system;
}

/**
 * The work behind `Simulation.replaceSystems`: swaps the functions of registered Systems, keyed by
 * full name ("hello.move"). Only `run` is taken from a definition: phase, queries, reads and
 * ordering stay as registered. Unknown names throw TAE1113; outside dev builds TAE1115.
 */
export function replaceSystemFunctions(
  registry: Registry,
  systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>,
  devBuild: boolean,
): void {
  if (!devBuild) throw coreErrors.hotReplaceOutsideDev({ method: "replaceSystems()" });
  const records = Object.entries(systems).map(([name, system]) => {
    const record = registry.systemRecord(name);
    if (record === undefined) {
      throw coreErrors.unknownSystem({ name, candidates: registry.similarNames("system", name) });
    }
    return { record, run: definitionOf(system).run };
  });
  // Every name is checked before anything changes, so a typo replaces nothing.
  for (const { record, run } of records) record.run = run;
}

/**
 * Fills the fields a hot replace added with their defaults in every Entity that has a changed
 * Component (M08 §18). Removed fields stay in the data until the next save; existing values are
 * never overwritten.
 */
export function fillAddedFields(world: World, report: HotReplaceReport): void {
  for (const change of report.components) {
    if (change.added.length === 0) continue;
    const registered = world.registry.component(change.name);
    if (registered === undefined) continue;
    const defaults = createData(registered.fields) as Record<string, unknown>;
    const query = world.query({ with: [change.name as ComponentName] });
    for (const entity of query.entities) {
      const data = (entity as unknown as Record<string, unknown>)[change.name];
      if (typeof data !== "object" || data === null) continue;
      for (const path of change.added) fillPath(data as Record<string, unknown>, defaults, path);
    }
  }
}

/** Copies the default at a dotted path into `data` when `data` has no value there. */
function fillPath(
  data: Record<string, unknown>,
  defaults: Record<string, unknown>,
  path: string,
): void {
  const keys = path.split(".");
  let target = data;
  let source = defaults;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (typeof target[key] !== "object" || target[key] === null) target[key] = {};
    target = target[key] as Record<string, unknown>;
    source = source[key] as Record<string, unknown>;
  }
  const last = keys[keys.length - 1];
  if (target[last] === undefined) target[last] = structuredClone(source[last]);
}

/** `plugins` and their dependencies, depth-first, each object once. */
function flattenPlugins(plugins: readonly Plugin[]): readonly Plugin[] {
  const seen = new Set<Plugin>();
  const ordered: Plugin[] = [];
  const visit = (plugin: Plugin): void => {
    if (seen.has(plugin)) return;
    seen.add(plugin);
    for (const dependency of plugin.plugins ?? []) visit(dependency);
    ordered.push(plugin);
  };
  for (const plugin of plugins) visit(plugin);
  return ordered;
}
