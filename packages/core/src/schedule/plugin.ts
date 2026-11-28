/**
 * Plugins and Behaviors (CORE-08): the only way to register anything.
 *
 * @module
 */

import type { ComponentDefinition } from "../ecs/component.ts";
import type { ResourceDefinition } from "../ecs/resource.ts";
import type { World } from "../ecs/world.ts";
import type { EventName } from "../../mod.ts";
import type { EventDefinition } from "../events/event.ts";
import type { Logger } from "../log/logger.ts";
import type { SeededRandom } from "../random/seeded_random.ts";
import { assertValidName } from "../ecs/names.ts";
import type { RegistryView } from "./registry.ts";
import type { SystemDefinition, SystemFunction } from "./system.ts";

/** What a Plugin's `setup` receives besides the World. */
export interface PluginContext {
  readonly registry: RegistryView;
  /** Category = the Plugin name. */
  readonly log: Logger;
  /** new SeededRandom(deriveSeed(world.seed, "plugin", pluginName)). */
  readonly random: SeededRandom;
}

/** A Game Developer's Component (+ Systems) that the editor can attach by name. Its name is the Component's name. */
export interface BehaviorDefinition {
  readonly kind: "behavior";
  readonly component: ComponentDefinition;
  readonly systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly doc: string;
}

/**
 * Define a Behavior; register it in a Plugin's `behaviors`. `doc` defaults to the Component's doc.
 * Throws TAE1004 when a System key is not camelCase.
 */
export function defineBehavior(definition: {
  readonly component: ComponentDefinition;
  readonly systems?: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly doc?: string;
}): BehaviorDefinition {
  for (const key of Object.keys(definition.systems ?? {})) assertValidName("System key", key);
  return {
    kind: "behavior",
    component: definition.component,
    systems: definition.systems ?? {},
    doc: definition.doc ?? definition.component.doc,
  };
}

/**
 * Any System definition, whatever its phase, queries and reads. The reads parameter is
 * `EventName` rather than `any`: `any` does not satisfy the constraint while no event is
 * registered in the program (EventName = never), for example when core is checked alone.
 */
// deno-lint-ignore no-explicit-any
export type AnySystemDefinition = SystemDefinition<any, any, EventName>;

/** A bundle of registrations: the only way to register anything. */
export interface Plugin {
  readonly kind: "plugin";
  /** camelCase, no dots, unique per Game ("hello", "render"). */
  readonly name: string;
  readonly doc: string;
  /** Plugins registered before this one (deduplicated by object identity). */
  readonly plugins: readonly Plugin[];
  readonly components: readonly ComponentDefinition[];
  readonly resources: readonly ResourceDefinition[];
  readonly events: readonly EventDefinition[];
  readonly behaviors: readonly BehaviorDefinition[];
  /** Key = short System name (camelCase, no dots). Full name = "<plugin>.<key>". */
  readonly systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  /**
   * Runs once after every Plugin registered and every Resource exists, outside phases, in Plugin
   * registration order. May return a disposer; disposers run in reverse order on dispose/stop.
   */
  readonly setup?: (world: World, ctx: PluginContext) => void | (() => void);
  /**
   * Optional async preparation (WASM, workers, large tables). Runs once per Simulation, after every
   * `setup`, outside phases, awaited by `Simulation.load()` in Plugin registration order (one at a
   * time, so logs and failures are deterministic). Systems of a Plugin whose load has not finished
   * must treat their Plugin as "not ready" and do nothing. The Plugin's disposer may run while its
   * load is still pending, so a load must tolerate resolving after dispose.
   */
  readonly load?: (world: World, ctx: PluginContext) => Promise<void>;
}

/**
 * Define a Plugin. Missing lists default to empty. Throws TAE1004 when the Plugin name or a System
 * key is not camelCase (/^[a-z][a-zA-Z0-9]*$/). Everything else (duplicates, Component, Resource,
 * event and label names) is checked when the Plugin is registered.
 */
export function definePlugin(definition: {
  readonly name: string;
  readonly doc?: string;
  readonly plugins?: readonly Plugin[];
  readonly components?: readonly ComponentDefinition[];
  readonly resources?: readonly ResourceDefinition[];
  readonly events?: readonly EventDefinition[];
  readonly behaviors?: readonly BehaviorDefinition[];
  readonly systems?: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly setup?: Plugin["setup"];
  readonly load?: Plugin["load"];
}): Plugin {
  assertValidName("Plugin", definition.name);
  for (const key of Object.keys(definition.systems ?? {})) assertValidName("System key", key);
  return {
    kind: "plugin",
    name: definition.name,
    doc: definition.doc ?? "",
    plugins: definition.plugins ?? [],
    components: definition.components ?? [],
    resources: definition.resources ?? [],
    events: definition.events ?? [],
    behaviors: definition.behaviors ?? [],
    systems: definition.systems ?? {},
    ...(definition.setup === undefined ? {} : { setup: definition.setup }),
    ...(definition.load === undefined ? {} : { load: definition.load }),
  };
}
