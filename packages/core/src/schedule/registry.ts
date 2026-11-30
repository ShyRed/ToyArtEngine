/**
 * The registry (CORE-08): everything a Game registered, with schemas, as a read-only view.
 *
 * Registration rules (§3.8 of the M01 contract):
 *
 * - Plugins register depth-first (a Plugin's `plugins` before the Plugin itself). The same Plugin
 *   object twice is ignored; two different objects with one name throw TAE1201.
 * - Plugin, Component, Resource, event and System key names and labels match
 *   `/^[a-z][a-zA-Z0-9]*$/`; a Component may not be named `id` (TAE1004).
 * - Each kind is its own namespace; a duplicate within a kind throws TAE1201 naming both Plugins.
 *   A label may not equal the short name (key) of any System (TAE1201).
 * - A Behavior registers its Component (`behavior: true`) and its Systems, prefixed with the owning
 *   Plugin's name. Within a Plugin, its own `systems` come first, then each Behavior's Systems.
 * - After {@link Registry.freeze} every registration throws TAE1203.
 *
 * @module
 */

import type { ComponentDefinition } from "../ecs/component.ts";
import type { ComponentMigration } from "../ecs/component_migration.ts";
import type { QuerySpec } from "../ecs/query.ts";
import type { ResourceDefinition } from "../ecs/resource.ts";
import type { Fields } from "../ecs/schema.ts";
import { coreErrors } from "../errors/core_errors.ts";
import { didYouMean } from "../errors/did_you_mean.ts";
import type { EventDefinition } from "../events/event.ts";
import type { ComponentName } from "../../mod.ts";
import { assertValidName } from "../ecs/names.ts";
import type { Phase } from "./phase.ts";
import type { AnySystemDefinition, Plugin } from "./plugin.ts";
import type { SystemFunction } from "./system.ts";
import { isDevBuild } from "../build_env.ts";
import { hotReplaceRegistry, type HotReplaceReport } from "./hot_replace.ts";

/** One registered Component. */
export interface RegisteredComponent {
  readonly name: ComponentName;
  readonly plugin: string;
  readonly doc: string;
  readonly fields: Fields;
  /** True when registered through a Behavior (the editor may attach it by name). */
  readonly behavior: boolean;
  /** True for visual-only Components (M03 §2.1): excluded from the default hashWorld set. */
  readonly visual: boolean;
  /** Schema version (M04 §4.1), copied from the definition. */
  readonly version: number;
  /** Upgrade steps from every older version, copied from the definition. */
  readonly migrations: readonly ComponentMigration[];
  /** False for runtime-derived Components (never in Level/Prefab documents). */
  readonly authored: boolean;
  /** False for Components never stored in Saves. */
  readonly persist: boolean;
  /** Names this Component had before a rename. */
  readonly formerNames: readonly string[];
}
/** One registered System. */
export interface RegisteredSystem {
  readonly name: string;
  readonly plugin: string;
  readonly phase: Phase;
  readonly doc?: string;
  readonly labels: readonly string[];
  readonly reads: readonly string[];
  readonly queries: readonly string[];
  readonly enabled: boolean;
}
/** Read-only view of everything registered: drives the editor (M08), the catalog (DEV-14) and automation. */
export interface RegistryView {
  /** Plugins in registration order (core first). */
  plugins(): readonly { readonly name: string; readonly doc: string }[];
  /** Components with their schemas, in registration order. */
  components(): readonly RegisteredComponent[];
  /** One Component by name, or undefined. */
  component(name: string): RegisteredComponent | undefined;
  /** Resources in registration order. */
  resources(): readonly { readonly name: string; readonly plugin: string; readonly doc: string }[];
  /** Event types with their field schemas, in registration order. */
  events(): readonly {
    readonly name: string;
    readonly plugin: string;
    readonly doc: string;
    readonly fields: Fields;
  }[];
  behaviors(): readonly {
    readonly name: string;
    readonly plugin: string;
    readonly systems: readonly string[];
  }[];
  /** In resolved execution order. */
  systems(): readonly RegisteredSystem[];
  /** "Did you mean" candidates (edit distance <= 2, at most 3). */
  similarNames(
    kind: "component" | "resource" | "event" | "system",
    name: string,
  ): readonly string[];
}

/** Internal: one registered Resource with its definition. */
export interface ResourceRecord {
  readonly name: string;
  readonly plugin: string;
  readonly doc: string;
  readonly definition: ResourceDefinition;
}

/** Internal: one registered event type with its definition. */
export interface EventRecord {
  readonly name: string;
  readonly plugin: string;
  readonly doc: string;
  readonly fields: Fields;
  readonly definition: EventDefinition;
}

/** Internal: one registered Behavior. */
export interface BehaviorRecord {
  readonly name: string;
  readonly plugin: string;
  readonly systems: readonly string[];
}

/** Internal, mutable record behind a {@link RegisteredSystem}. */
export interface SystemRecord extends RegisteredSystem {
  /** Short name: the key in the Plugin's (or Behavior's) `systems`. */
  readonly key: string;
  /** Position in registration order (Plugin order, then key insertion order). */
  readonly index: number;
  /** The run function; behavior hot reload (M08 §18) swaps it in place. */
  run: AnySystemDefinition["run"];
  /** Declared queries by local name. */
  readonly querySpecs: Readonly<Record<string, QuerySpec>>;
  /** Declared ordering references, as written. */
  readonly after: readonly string[];
  readonly before: readonly string[];
  enabled: boolean;
}

/** Internal: a registered Plugin with its definition. */
export interface PluginRecord {
  readonly name: string;
  readonly doc: string;
  readonly plugin: Plugin;
}

const NO_STRINGS: readonly string[] = Object.freeze([]);
const NO_MIGRATIONS: readonly ComponentMigration[] = Object.freeze([]);

/** The registered form of a Component definition. */
function componentRecord(
  definition: ComponentDefinition,
  plugin: string,
  behavior: boolean,
): RegisteredComponent {
  return {
    name: definition.name as ComponentName,
    plugin,
    doc: definition.doc,
    fields: definition.fields,
    behavior,
    visual: definition.visual === true,
    version: definition.version ?? 1,
    migrations: definition.migrations ?? NO_MIGRATIONS,
    authored: definition.authored ?? true,
    persist: definition.persist ?? true,
    formerNames: definition.formerNames ?? NO_STRINGS,
  };
}

/**
 * Internal registry. createSimulation registers every Plugin, then freezes it; the public side is
 * the {@link RegistryView} it implements.
 */
export class Registry implements RegistryView {
  #frozen = false;
  readonly #plugins: PluginRecord[] = [];
  readonly #pluginByName = new Map<string, PluginRecord>();
  /** Plugin objects currently being registered (guards against cycles in `plugins`). */
  readonly #inProgress = new Set<Plugin>();
  readonly #components: RegisteredComponent[] = [];
  readonly #componentByName = new Map<string, RegisteredComponent>();
  readonly #resources: ResourceRecord[] = [];
  readonly #resourceByName = new Map<string, ResourceRecord>();
  readonly #events: EventRecord[] = [];
  readonly #eventByName = new Map<string, EventRecord>();
  readonly #behaviors: BehaviorRecord[] = [];
  /** Systems in registration order. */
  readonly #systemsByRegistration: SystemRecord[] = [];
  /** Systems in resolved execution order (registration order until the schedule is resolved). */
  #systemsInOrder: SystemRecord[] = this.#systemsByRegistration;
  readonly #systemByName = new Map<string, SystemRecord>();
  /** System short name -> Plugin of the first System with that key. */
  readonly #systemKeyOwner = new Map<string, string>();
  /** Label -> Plugin that first declared it. */
  readonly #labelOwner = new Map<string, string>();

  /** True once {@link freeze} ran. */
  get frozen(): boolean {
    return this.#frozen;
  }

  /** Register a Plugin and, first, its `plugins` (depth-first). Throws TAE1004, TAE1201 or TAE1203. */
  register(plugin: Plugin): void {
    if (this.#frozen) {
      throw coreErrors.registryFrozen({ kind: "Plugin", name: String(plugin?.name) });
    }
    if (this.#inProgress.has(plugin)) return;
    const existing = this.#pluginByName.get(plugin.name);
    if (existing !== undefined) {
      if (existing.plugin === plugin) return;
      throw coreErrors.duplicateName({
        kind: "Plugin",
        name: plugin.name,
        firstPlugin: existing.name,
        secondPlugin: plugin.name,
      });
    }
    assertValidName("Plugin", plugin.name);

    this.#inProgress.add(plugin);
    try {
      for (const dependency of plugin.plugins ?? []) this.register(dependency);
    } finally {
      this.#inProgress.delete(plugin);
    }
    // A dependency may have registered a different Plugin object with this name meanwhile.
    const raced = this.#pluginByName.get(plugin.name);
    if (raced !== undefined) {
      if (raced.plugin === plugin) return;
      throw coreErrors.duplicateName({
        kind: "Plugin",
        name: plugin.name,
        firstPlugin: raced.name,
        secondPlugin: plugin.name,
      });
    }

    const record: PluginRecord = { name: plugin.name, doc: plugin.doc ?? "", plugin };
    this.#plugins.push(record);
    this.#pluginByName.set(plugin.name, record);

    for (const component of plugin.components ?? []) {
      this.#addComponent(component, plugin.name, false);
    }
    for (const resource of plugin.resources ?? []) this.#addResource(resource, plugin.name);
    for (const event of plugin.events ?? []) this.#addEvent(event, plugin.name);
    for (const behavior of plugin.behaviors ?? []) {
      this.#addComponent(behavior.component, plugin.name, true);
    }
    for (const [key, system] of Object.entries(plugin.systems ?? {})) {
      this.#addSystem(plugin.name, key, system);
    }
    for (const behavior of plugin.behaviors ?? []) {
      const systemNames: string[] = [];
      for (const [key, system] of Object.entries(behavior.systems ?? {})) {
        systemNames.push(this.#addSystem(plugin.name, key, system).name);
      }
      this.#behaviors.push({
        name: behavior.component.name,
        plugin: plugin.name,
        systems: systemNames,
      });
    }
  }

  /**
   * Freeze the registry: checks that every System's `reads` names a registered event (TAE1204);
   * afterwards {@link register} throws TAE1203.
   */
  freeze(): void {
    for (const system of this.#systemsByRegistration) {
      for (const event of system.reads) {
        if (!this.#eventByName.has(event)) {
          throw coreErrors.unknownEvent({
            name: event,
            site: `the \`reads\` of ${system.name}`,
            candidates: this.similarNames("event", event),
          });
        }
      }
    }
    this.#frozen = true;
  }

  /** Internal: replace the execution order after schedule resolution. */
  setSystemOrder(ordered: readonly SystemRecord[]): void {
    this.#systemsInOrder = [...ordered];
  }

  /** Internal: Plugins in registration order, with their definitions. */
  pluginRecords(): readonly PluginRecord[] {
    return this.#plugins;
  }

  /** Internal: one Plugin by name. */
  pluginRecord(name: string): PluginRecord | undefined {
    return this.#pluginByName.get(name);
  }

  /**
   * Replaces registered Plugins by name with new definitions (M08 §18, dev builds only): System
   * functions and Component schemas. Structural changes are skipped and reported. Throws TAE1115
   * outside dev builds.
   */
  hotReplace(plugins: readonly Plugin[]): HotReplaceReport {
    return hotReplaceRegistry(this, plugins, isDevBuild());
  }

  /** Internal (hot replace): the Plugin `name` is now `plugin`. */
  replacePluginDefinition(name: string, plugin: Plugin): void {
    const index = this.#plugins.findIndex((record) => record.name === name);
    if (index === -1) return;
    const record: PluginRecord = { name, doc: plugin.doc ?? "", plugin };
    this.#plugins[index] = record;
    this.#pluginByName.set(name, record);
  }

  /** Internal (hot replace): swaps a registered Component's schema, doc and flags. */
  replaceComponentDefinition(definition: ComponentDefinition): void {
    const existing = this.#componentByName.get(definition.name);
    if (existing === undefined) return;
    const record = componentRecord(definition, existing.plugin, existing.behavior);
    this.#components[this.#components.indexOf(existing)] = record;
    this.#componentByName.set(definition.name, record);
  }

  /** Internal: Resources in registration order, with their definitions. */
  resourceRecords(): readonly ResourceRecord[] {
    return this.#resources;
  }

  /** Internal: one event type with its definition. */
  eventRecord(name: string): EventRecord | undefined {
    return this.#eventByName.get(name);
  }

  /** Internal: Systems in registration order. */
  systemRecords(): readonly SystemRecord[] {
    return this.#systemsByRegistration;
  }

  /** Internal: one System by full name. */
  systemRecord(name: string): SystemRecord | undefined {
    return this.#systemByName.get(name);
  }

  plugins(): readonly { readonly name: string; readonly doc: string }[] {
    return this.#plugins;
  }

  components(): readonly RegisteredComponent[] {
    return this.#components;
  }

  component(name: string): RegisteredComponent | undefined {
    return this.#componentByName.get(name);
  }

  resources(): readonly { readonly name: string; readonly plugin: string; readonly doc: string }[] {
    return this.#resources;
  }

  events(): readonly {
    readonly name: string;
    readonly plugin: string;
    readonly doc: string;
    readonly fields: Fields;
  }[] {
    return this.#events;
  }

  behaviors(): readonly BehaviorRecord[] {
    return this.#behaviors;
  }

  systems(): readonly RegisteredSystem[] {
    return this.#systemsInOrder;
  }

  similarNames(
    kind: "component" | "resource" | "event" | "system",
    name: string,
  ): readonly string[] {
    switch (kind) {
      case "component":
        return didYouMean(name, [...this.#componentByName.keys()]);
      case "resource":
        return didYouMean(name, [...this.#resourceByName.keys()]);
      case "event":
        return didYouMean(name, [...this.#eventByName.keys()]);
      case "system":
        return didYouMean(name, [...this.#systemByName.keys()]);
    }
  }

  #addComponent(definition: ComponentDefinition, plugin: string, behavior: boolean): void {
    assertValidName("Component", definition.name);
    const existing = this.#componentByName.get(definition.name);
    if (existing !== undefined) {
      throw coreErrors.duplicateName({
        kind: "Component",
        name: definition.name,
        firstPlugin: existing.plugin,
        secondPlugin: plugin,
      });
    }
    const record = componentRecord(definition, plugin, behavior);
    this.#components.push(record);
    this.#componentByName.set(definition.name, record);
  }

  #addResource(definition: ResourceDefinition, plugin: string): void {
    assertValidName("Resource", definition.name);
    const existing = this.#resourceByName.get(definition.name);
    if (existing !== undefined) {
      throw coreErrors.duplicateName({
        kind: "Resource",
        name: definition.name,
        firstPlugin: existing.plugin,
        secondPlugin: plugin,
      });
    }
    const record: ResourceRecord = {
      name: definition.name,
      plugin,
      doc: definition.doc,
      definition,
    };
    this.#resources.push(record);
    this.#resourceByName.set(definition.name, record);
  }

  #addEvent(definition: EventDefinition, plugin: string): void {
    assertValidName("Event", definition.name);
    const existing = this.#eventByName.get(definition.name);
    if (existing !== undefined) {
      throw coreErrors.duplicateName({
        kind: "Event",
        name: definition.name,
        firstPlugin: existing.plugin,
        secondPlugin: plugin,
      });
    }
    const record: EventRecord = {
      name: definition.name,
      plugin,
      doc: definition.doc,
      fields: definition.fields,
      definition,
    };
    this.#events.push(record);
    this.#eventByName.set(definition.name, record);
  }

  #addSystem(
    plugin: string,
    key: string,
    system: SystemFunction | AnySystemDefinition,
  ): SystemRecord {
    assertValidName("System key", key);
    const name = `${plugin}.${key}`;
    const existing = this.#systemByName.get(name);
    if (existing !== undefined) {
      throw coreErrors.duplicateName({
        kind: "System",
        name,
        firstPlugin: existing.plugin,
        secondPlugin: plugin,
      });
    }
    const labelOwner = this.#labelOwner.get(key);
    if (labelOwner !== undefined) {
      throw coreErrors.duplicateName({
        kind: "Label",
        name: key,
        firstPlugin: labelOwner,
        secondPlugin: plugin,
      });
    }

    const definition: AnySystemDefinition = typeof system === "function"
      ? { kind: "system", phase: "tick", run: system as AnySystemDefinition["run"] }
      : system;
    const labels = definition.labels ?? NO_STRINGS;
    for (const label of labels) {
      assertValidName("Label", label);
      const keyOwner = label === key ? plugin : this.#systemKeyOwner.get(label);
      if (keyOwner !== undefined) {
        throw coreErrors.duplicateName({
          kind: "Label",
          name: label,
          firstPlugin: keyOwner,
          secondPlugin: plugin,
        });
      }
    }
    for (const label of labels) {
      if (!this.#labelOwner.has(label)) this.#labelOwner.set(label, plugin);
    }
    if (!this.#systemKeyOwner.has(key)) this.#systemKeyOwner.set(key, plugin);

    const querySpecs: Readonly<Record<string, QuerySpec>> = definition.queries ?? {};
    const record: SystemRecord = {
      name,
      key,
      plugin,
      phase: definition.phase ?? "tick",
      ...(definition.doc === undefined ? {} : { doc: definition.doc }),
      labels: [...labels],
      reads: [...(definition.reads ?? NO_STRINGS)],
      queries: Object.keys(querySpecs),
      querySpecs,
      after: [...(definition.after ?? NO_STRINGS)],
      before: [...(definition.before ?? NO_STRINGS)],
      enabled: true,
      index: this.#systemsByRegistration.length,
      run: definition.run,
    };
    this.#systemsByRegistration.push(record);
    this.#systemByName.set(name, record);
    return record;
  }
}
