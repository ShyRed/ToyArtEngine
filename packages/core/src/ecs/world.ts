/**
 * The World (CORE-01, CORE-11, CORE-14): the ECS container and the one structural-change rule.
 *
 * Outside a phase, `spawn`/`despawn`/`add`/`remove` apply at once and query hooks run inside the
 * call. Inside a phase they are queued and applied at the phase-end flush, so nothing the World
 * reports changes while Systems iterate. Field writes are never deferred.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import type { EventBus } from "../events/event_bus.ts";
import type { Seed } from "../random/derive_seed.ts";
import type { RegistryView } from "../schedule/registry.ts";
import type { Phase } from "../schedule/phase.ts";
import { type Command, CommandQueue } from "./command_queue.ts";
import type { DeepPartial, Entity, EntityId, EntityWith, SpawnData } from "./entity.ts";
import { createData, validateData } from "./field_values.ts";
import { type Query, QueryImpl, queryKey, type QuerySpec } from "./query.ts";
import type { ResourceDefinition } from "./resource.ts";
import type { Fields, FieldsData } from "./schema.ts";
import type { ComponentName, ComponentTypes, ResourceName, ResourceTypes } from "../../mod.ts";

/** Reject keys of `D` that are not registered Component names (excess-key check for generic spawn). */
type OnlyComponents<D> = D & { readonly [K in Exclude<keyof D, ComponentName>]: never };

/** The ECS container. Created by createSimulation (engine: createGame). */
export interface World {
  /** The Game Seed. Every derived Seed starts here. */
  readonly seed: Seed;
  /** Everything registered, with schemas (editor, catalog, automation). */
  readonly registry: RegistryView;
  /** Emit events and create external readers (tests, tools). Systems use ctx.events. */
  readonly events: EventBus;
  /** The phase currently running, or null outside phases. */
  readonly phase: Phase | null;
  /** True inside a phase: structural changes are queued until the phase-end flush. */
  readonly isDeferring: boolean;
  /** Number of live Entities (pending spawns excluded). */
  readonly size: number;
  /** Live Entities in an unordered dense array. Do not mutate; do not keep across phases. */
  readonly entities: readonly Entity[];

  /**
   * Create an Entity. Copies `data` deeply and fills schema defaults; with validation on, validates and
   * throws one TAE1003 listing every problem. Unknown Component names throw TAE1001 (always checked).
   * Outside a phase the Entity is live at once and `onEntityAdded` hooks run inside the call. Inside a
   * phase it is pending until the phase-end flush: it has its id and data, but no query, `get`,
   * `isAlive` or `findByName` sees it yet.
   */
  spawn<const D extends SpawnData>(data: OnlyComponents<D>): EntityWith<keyof D & ComponentName>;
  /**
   * Despawn an Entity and, in the same flush, every Entity whose `parent.entity` points at it
   * (recursively, parent first, then children in ascending id order). Despawning twice is a no-op.
   */
  despawn(entity: Entity): void;
  /** Add a Component (schema defaults fill missing fields), or replace its data if present. TAE1002 if not alive. */
  add<K extends ComponentName>(
    entity: Entity,
    name: K,
    data?: DeepPartial<ComponentTypes[K]>,
  ): void;
  /**
   * The Entity's Component data, adding the Component first (defaults merged with `init`) if it is
   * missing. Inside a phase a missing Component is queued like `add`, and the returned object is the
   * one the flush attaches: later `ensure` calls for the same Entity and name before the flush return
   * that same pending object, and writes to it are kept. Use it to append to list-like Components
   * (`tween()` does). TAE1002 if not alive.
   */
  ensure<K extends ComponentName>(
    entity: Entity,
    name: K,
    init?: DeepPartial<ComponentTypes[K]>,
  ): ComponentTypes[K];
  /** Remove a Component. Removing a missing Component does nothing. TAE1002 if not alive. */
  remove(entity: Entity, name: ComponentName): void;
  /** Type guard: does the Entity currently have this Component (as the World reports it)? */
  has<K extends ComponentName>(entity: Entity, name: K): entity is EntityWith<K>;
  /** The live Entity with this id, or undefined. */
  get(id: EntityId): Entity | undefined;
  /** True from the flush that spawned it until the flush that despawned it. */
  isAlive(entity: Entity): boolean;
  /** The live Entity whose `name.value` equals `name` (lowest id if several). Linear scan: setup code only. */
  findByName(name: string): Entity | undefined;
  /** A cached Query. The same spec (in any name order) returns the same Query. Setup code; Systems declare queries. */
  query<const W extends ComponentName>(spec: QuerySpec<W>): Query<W>;
  /** A registered Resource (Map lookup, no allocation). Unknown names throw TAE1202 with did-you-mean. */
  resource<N extends ResourceName>(name: N): ResourceTypes[N];
  /** Apply queued structural changes now. Only legal outside Systems; the scheduler calls it at phase end. */
  flush(): void;
}

/**
 * Most rounds one flush may need, and the deepest nesting of immediate structural changes made by
 * query hooks outside phases. One more throws TAE1007 (runaway hook cascade).
 */
export const MAX_FLUSH_ROUNDS = 16;

/** Options of {@link createWorld}. */
export interface WorldOptions {
  /** The Game Seed. */
  readonly seed: Seed;
  /** The registry (frozen, or at least complete for every Component the World will see). */
  readonly registry: RegistryView;
  /** The event bus; may be attached later with {@link WorldInternals.setEvents}. */
  readonly events?: EventBus;
  /** Validate spawn/add/ensure data against schemas (TAE1003). Default true. */
  readonly validate?: boolean;
  /**
   * Resources to create now, in this order (registration order). Each `create(world)` runs once,
   * with this World, after the earlier ones exist. More may be added with `setResource`.
   */
  readonly resources?: readonly ResourceDefinition[];
}

/**
 * The World plus the controls createSimulation drives. Game code only ever sees {@link World}.
 *
 * Phase protocol for the scheduler: `beginPhase(p)`, run the phase's Systems, then `endPhase()`,
 * which applies the queued structural changes (the phase-end flush, hooks included, still inside
 * the phase) and then sets `phase` back to null, also when the flush throws. The public
 * `world.flush()` throws TAE1110 inside a phase, so a System can never flush.
 */
export interface WorldInternals extends World {
  /** Enter a phase: structural changes are queued from now on. TAE1110 if already inside one. */
  beginPhase(phase: Phase): void;
  /** Flush the queued structural changes, then leave the phase (`phase` is null afterwards). */
  endPhase(): void;
  /** Store a created Resource value under its name (createSimulation, in registration order). */
  setResource(name: string, value: unknown): void;
  /** Attach the event bus when it is created after the World. */
  setEvents(events: EventBus): void;
  /** Drop the cached Component schemas (after a hot replace swapped them in the registry, M08 §18). */
  forgetSchemas(): void;
}

/** Internal: create the World implementation. createSimulation is the only caller outside tests. */
export function createWorld(options: WorldOptions): WorldInternals {
  return new WorldImpl(options);
}

/** An Entity object as the World sees it: Component keys are writable here, and only here. */
type MutableEntity = { readonly id: EntityId } & Record<string, unknown>;

/** Bookkeeping for one Entity that is live or pending (spawned inside a phase, not yet flushed). */
interface EntityState {
  readonly entity: MutableEntity;
  /** Spawned inside a phase and not flushed yet: invisible to queries, get, isAlive, findByName. */
  pending: boolean;
  /** despawn() was called; later calls are no-ops. */
  despawnQueued: boolean;
  /**
   * Its despawn is being applied: it has left every Query and its removed hooks are running.
   * Component changes those hooks make apply to the object only (no membership, no hooks).
   */
  despawning: boolean;
  /** Slot in the dense live array; -1 while pending. */
  index: number;
}

const NO_QUERIES: readonly QueryImpl<ComponentName>[] = [];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class WorldImpl implements WorldInternals {
  readonly seed: Seed;
  readonly registry: RegistryView;
  readonly #validate: boolean;
  #events: EventBus | undefined;
  #phase: Phase | null = null;
  /** Live (flushed) Entities, dense, unordered. */
  readonly #live: MutableEntity[] = [];
  /** Live and pending Entities by id. A despawned Entity has no entry. */
  readonly #states = new Map<number, EntityState>();
  #nextId = 1;
  readonly #queue = new CommandQueue();
  /** Data objects of queued adds by Entity id and Component name (`ensure` returns them). */
  readonly #pendingAdds = new Map<number, Map<string, unknown>>();
  /** Queries by canonical key, and in creation order (hooks run in creation order). */
  readonly #queries = new Map<string, QueryImpl<ComponentName>>();
  readonly #queryList: QueryImpl<ComponentName>[] = [];
  /** Queries whose `with` or `without` names a Component, in creation order. */
  readonly #queriesByName = new Map<string, QueryImpl<ComponentName>[]>();
  /** Schemas of the Component names seen so far (a Map hit keeps `has` allocation-free). */
  readonly #fieldsByName = new Map<string, Fields>();
  readonly #resources = new Map<string, unknown>();
  /** Nesting depth of immediate structural changes outside phases. */
  #depth = 0;

  constructor(options: WorldOptions) {
    this.seed = options.seed;
    this.registry = options.registry;
    this.#events = options.events;
    this.#validate = options.validate ?? true;
    for (const definition of options.resources ?? []) {
      this.#resources.set(definition.name, definition.create(this));
    }
  }

  get events(): EventBus {
    if (this.#events === undefined) {
      throw new Error("World.events is not attached yet (createSimulation attaches it).");
    }
    return this.#events;
  }

  get phase(): Phase | null {
    return this.#phase;
  }

  get isDeferring(): boolean {
    return this.#phase !== null;
  }

  get size(): number {
    return this.#live.length;
  }

  get entities(): readonly Entity[] {
    return this.#live;
  }

  // --- structural changes --------------------------------------------------------------------

  spawn<const D extends SpawnData>(data: OnlyComponents<D>): EntityWith<keyof D & ComponentName> {
    const entity = this.#buildEntity(data);
    const state: EntityState = {
      entity,
      pending: true,
      despawnQueued: false,
      despawning: false,
      index: -1,
    };
    this.#states.set(entity.id, state);
    if (this.#phase !== null) {
      this.#queue.push("spawn", entity, "", undefined);
    } else {
      this.#enter();
      try {
        this.#applySpawn(state);
      } finally {
        this.#depth--;
      }
    }
    return entity as unknown as EntityWith<keyof D & ComponentName>;
  }

  despawn(entity: Entity): void {
    const state = this.#states.get(entity.id);
    if (state === undefined || state.entity !== entity || state.despawnQueued) return;
    state.despawnQueued = true;
    if (this.#phase !== null) {
      this.#queue.push("despawn", entity, "", undefined);
      return;
    }
    this.#enter();
    try {
      this.#applyDespawnTree(state);
    } finally {
      this.#depth--;
    }
  }

  add<K extends ComponentName>(
    entity: Entity,
    name: K,
    data?: DeepPartial<ComponentTypes[K]>,
  ): void {
    const fields = this.#fieldsOf(name, "world.add()");
    const state = this.#stateOf(entity, "world.add()");
    const value = this.#createChecked(fields, name, data, "world.add()");
    if (this.#phase !== null) {
      this.#queue.push("add", entity, name, value);
      this.#setPendingAdd(entity.id, name, value);
      return;
    }
    this.#enter();
    try {
      this.#applyAdd(state, name, value);
    } finally {
      this.#depth--;
    }
  }

  ensure<K extends ComponentName>(
    entity: Entity,
    name: K,
    init?: DeepPartial<ComponentTypes[K]>,
  ): ComponentTypes[K] {
    const fields = this.#fieldsOf(name, "world.ensure()");
    const state = this.#stateOf(entity, "world.ensure()");
    const current = state.entity[name];
    if (current !== undefined) return current as ComponentTypes[K];
    if (this.#phase !== null) {
      const pending = this.#pendingAdds.get(entity.id)?.get(name);
      if (pending !== undefined) return pending as ComponentTypes[K];
    }
    const value = this.#createChecked(fields, name, init, "world.ensure()");
    if (this.#phase !== null) {
      this.#queue.push("add", entity, name, value);
      this.#setPendingAdd(entity.id, name, value);
      return value as ComponentTypes[K];
    }
    this.#enter();
    try {
      this.#applyAdd(state, name, value);
    } finally {
      this.#depth--;
    }
    return (state.entity[name] ?? value) as ComponentTypes[K];
  }

  remove(entity: Entity, name: ComponentName): void {
    this.#fieldsOf(name, "world.remove()");
    const state = this.#stateOf(entity, "world.remove()");
    if (this.#phase !== null) {
      this.#queue.push("remove", entity, name, undefined);
      this.#pendingAdds.get(entity.id)?.delete(name);
      return;
    }
    if (state.entity[name] === undefined) return;
    this.#enter();
    try {
      this.#applyRemove(state, name);
    } finally {
      this.#depth--;
    }
  }

  // --- reads ---------------------------------------------------------------------------------

  has<K extends ComponentName>(entity: Entity, name: K): entity is EntityWith<K> {
    this.#fieldsOf(name, "world.has()");
    const state = this.#states.get(entity.id);
    return state !== undefined && state.entity === entity && state.entity[name] !== undefined;
  }

  get(id: EntityId): Entity | undefined {
    const state = this.#states.get(id);
    return state === undefined || state.pending ? undefined : state.entity;
  }

  isAlive(entity: Entity): boolean {
    const state = this.#states.get(entity.id);
    return state !== undefined && !state.pending && state.entity === entity;
  }

  findByName(name: string): Entity | undefined {
    let found: MutableEntity | undefined;
    for (const entity of this.#live) {
      const label = entity.name as { value?: unknown } | undefined;
      if (label === undefined || label.value !== name) continue;
      if (found === undefined || entity.id < found.id) found = entity;
    }
    return found;
  }

  query<const W extends ComponentName>(spec: QuerySpec<W>): Query<W> {
    for (const name of spec.with) this.#fieldsOf(name, "world.query()");
    for (const name of spec.without ?? []) this.#fieldsOf(name, "world.query()");
    const key = queryKey(spec);
    const cached = this.#queries.get(key);
    if (cached !== undefined) return cached as unknown as Query<W>;
    const query = new QueryImpl<ComponentName>(spec);
    for (const entity of this.#live) {
      if (query.matches(entity)) query.insert(entity);
    }
    this.#queries.set(key, query);
    this.#queryList.push(query);
    for (const name of new Set([...query.withNames, ...query.withoutNames])) {
      const list = this.#queriesByName.get(name);
      if (list === undefined) this.#queriesByName.set(name, [query]);
      else list.push(query);
    }
    return query as unknown as Query<W>;
  }

  resource<N extends ResourceName>(name: N): ResourceTypes[N] {
    const value = this.#resources.get(name);
    if (value === undefined && !this.#resources.has(name)) {
      throw coreErrors.unknownResource({
        name,
        candidates: [...this.registry.similarNames("resource", name)],
      });
    }
    return value as ResourceTypes[N];
  }

  flush(): void {
    if (this.#phase !== null) {
      throw coreErrors.calledInsidePhase({ method: "world.flush()", phase: this.#phase });
    }
    this.#drain();
  }

  // --- internals for createSimulation --------------------------------------------------------

  beginPhase(phase: Phase): void {
    if (this.#phase !== null) {
      throw coreErrors.calledInsidePhase({ method: `beginPhase("${phase}")`, phase: this.#phase });
    }
    this.#phase = phase;
  }

  endPhase(): void {
    try {
      this.#drain();
    } finally {
      this.#phase = null;
    }
  }

  setResource(name: string, value: unknown): void {
    this.#resources.set(name, value);
  }

  setEvents(events: EventBus): void {
    this.#events = events;
  }

  forgetSchemas(): void {
    this.#fieldsByName.clear();
  }

  // --- private helpers -----------------------------------------------------------------------

  /** Schema of a registered Component; TAE1001 with did-you-mean otherwise. */
  #fieldsOf(name: string, site: string): Fields {
    const cached = this.#fieldsByName.get(name);
    if (cached !== undefined) return cached;
    const registered = typeof name === "string" ? this.registry.component(name) : undefined;
    if (registered === undefined) {
      const text = String(name);
      throw coreErrors.unknownComponent({
        name: text,
        site,
        candidates: [...this.registry.similarNames("component", text)],
      });
    }
    this.#fieldsByName.set(name, registered.fields);
    return registered.fields;
  }

  /** The state of a live or pending Entity of this World; TAE1002 otherwise. */
  #stateOf(entity: Entity, site: string): EntityState {
    const state = this.#states.get(entity.id);
    if (state === undefined || state.entity !== entity) {
      throw coreErrors.entityNotAlive({ entity: entity.id, operation: site });
    }
    return state;
  }

  /** Full Component data from a partial init, validated when validation is on (TAE1003). */
  #createChecked(fields: Fields, name: string, init: unknown, site: string): unknown {
    const value = createData(fields, init as DeepPartial<FieldsData<Fields>>);
    if (this.#validate) {
      const problems = validateData(fields, value, name);
      if (problems.length > 0) throw coreErrors.invalidComponentData({ site }, problems);
    }
    return value;
  }

  /** A new Entity object from spawn data: every name checked (TAE1001), all problems collected (TAE1003). */
  #buildEntity(data: unknown): MutableEntity {
    const site = "world.spawn()";
    if (!isPlainObject(data)) {
      throw coreErrors.invalidComponentData({ site }, [{
        path: "",
        message: "expected an object of Component data, e.g. { transform: {} }",
        expected: "object",
        received: data === null ? "null" : typeof data,
      }]);
    }
    const names = Object.keys(data).filter((name) => data[name] !== undefined);
    const schemas = names.map((name) => this.#fieldsOf(name, site));
    const problems: ValidationProblem[] = [];
    const components: unknown[] = [];
    for (let i = 0; i < names.length; i++) {
      const value = createData(schemas[i], data[names[i]] as DeepPartial<FieldsData<Fields>>);
      if (this.#validate) problems.push(...validateData(schemas[i], value, names[i]));
      components.push(value);
    }
    if (problems.length > 0) throw coreErrors.invalidComponentData({ site }, problems);
    // The id is taken only once the data is valid, so failed spawns leave no gaps.
    const entity = { id: this.#nextId++ as EntityId } as MutableEntity;
    for (let i = 0; i < names.length; i++) entity[names[i]] = components[i];
    return entity;
  }

  #setPendingAdd(id: number, name: string, value: unknown): void {
    let byName = this.#pendingAdds.get(id);
    if (byName === undefined) {
      byName = new Map();
      this.#pendingAdds.set(id, byName);
    }
    byName.set(name, value);
  }

  /** Count one level of immediate change nesting; TAE1007 past the cap. */
  #enter(): void {
    if (this.#depth >= MAX_FLUSH_ROUNDS) {
      throw coreErrors.flushRunaway({ rounds: MAX_FLUSH_ROUNDS });
    }
    this.#depth++;
  }

  /** Apply queued commands in FIFO order, in rounds; hooks' changes form the next round. */
  #drain(): void {
    const queue = this.#queue;
    if (queue.length === 0) return;
    let round = 1;
    let roundEnd = queue.length;
    let index = 0;
    let applying = false;
    try {
      for (; index < queue.length; index++) {
        if (index === roundEnd) {
          round++;
          if (round > MAX_FLUSH_ROUNDS) throw coreErrors.flushRunaway({ rounds: MAX_FLUSH_ROUNDS });
          roundEnd = queue.length;
        }
        applying = true;
        this.#apply(queue.at(index));
        applying = false;
      }
    } catch (error) {
      this.#dropCommands(applying ? index + 1 : index);
      throw error;
    } finally {
      queue.clear();
      this.#pendingAdds.clear();
    }
  }

  /** Forget commands from `start` on: their spawns never happen, their despawns may be retried. */
  #dropCommands(start: number): void {
    for (let i = start; i < this.#queue.length; i++) {
      const command = this.#queue.at(i);
      const state = this.#states.get(command.entity.id);
      if (state === undefined || state.entity !== command.entity) continue;
      if (command.kind === "spawn" && state.pending) this.#states.delete(command.entity.id);
      if (command.kind === "despawn") state.despawnQueued = false;
    }
  }

  #apply(command: Command): void {
    const state = this.#states.get(command.entity.id);
    if (state === undefined || state.entity !== command.entity) return; // despawned meanwhile
    switch (command.kind) {
      case "spawn":
        if (state.pending) this.#applySpawn(state);
        return;
      case "add":
        if (!state.pending) this.#applyAdd(state, command.name, command.data);
        return;
      case "remove":
        if (!state.pending) this.#applyRemove(state, command.name);
        return;
      case "despawn":
        if (state.pending) {
          this.#states.delete(command.entity.id);
          return;
        }
        this.#applyDespawnTree(state);
        return;
    }
  }

  #applySpawn(state: EntityState): void {
    const entity = state.entity;
    state.pending = false;
    state.index = this.#live.length;
    this.#live.push(entity);
    const gained: QueryImpl<ComponentName>[] = [];
    for (const query of this.#queryList) {
      if (query.matches(entity)) {
        query.insert(entity);
        gained.push(query);
      }
    }
    for (const query of gained) query.runAddedHooks(entity);
  }

  #applyAdd(state: EntityState, name: string, value: unknown): void {
    const entity = state.entity;
    if (entity[name] !== undefined) {
      // Replacing keeps membership and runs no hooks (§3.4 flush rule 5).
      entity[name] = value;
      return;
    }
    if (state.despawning) {
      entity[name] = value; // leaving every Query anyway (see #applyDespawnOne)
      return;
    }
    const related = this.#queriesByName.get(name) ?? NO_QUERIES;
    // Queries that exclude `name` lose the Entity; their hooks run while it still matches.
    this.#leaveAndRunRemovedHooks(entity, related, name, "without");
    if (this.#states.get(entity.id) !== state || entity[name] !== undefined) return;
    entity[name] = value;
    this.#reconcile(entity, related);
  }

  #applyRemove(state: EntityState, name: string): void {
    const entity = state.entity;
    if (entity[name] === undefined) return;
    if (state.despawning) {
      delete entity[name]; // leaving every Query anyway (see #applyDespawnOne)
      return;
    }
    const related = this.#queriesByName.get(name) ?? NO_QUERIES;
    // Queries that need `name` lose the Entity; their hooks still see the data.
    this.#leaveAndRunRemovedHooks(entity, related, name, "with");
    if (this.#states.get(entity.id) !== state || entity[name] === undefined) return;
    delete entity[name];
    this.#reconcile(entity, related);
  }

  /**
   * Take the Entity out of every Query in `related` that lists `name` in its `list` and has it
   * as a member, then run those Queries' removed hooks. Membership goes first, so a structural
   * change a hook makes at once (outside phases) finds the Entity already gone from these Queries
   * and cannot run the same hook again; the Component keys stay until afterwards, so hooks still
   * read the data.
   */
  #leaveAndRunRemovedHooks(
    entity: MutableEntity,
    related: readonly QueryImpl<ComponentName>[],
    name: string,
    list: "with" | "without",
  ): void {
    let leaving: QueryImpl<ComponentName>[] | undefined;
    for (const query of related) {
      const names = list === "with" ? query.withNames : query.withoutNames;
      if (query.has(entity) && names.includes(name)) (leaving ??= []).push(query);
    }
    if (leaving === undefined) return;
    for (const query of leaving) query.delete(entity);
    for (const query of leaving) query.runRemovedHooks(entity);
  }

  /** Bring membership of `queries` in line with the Entity's keys; run added hooks for new members. */
  #reconcile(entity: MutableEntity, queries: readonly QueryImpl<ComponentName>[]): void {
    let gained: QueryImpl<ComponentName>[] | undefined;
    for (const query of queries) {
      const member = query.has(entity);
      const matches = query.matches(entity);
      if (member && !matches) {
        query.delete(entity);
      } else if (!member && matches) {
        query.insert(entity);
        (gained ??= []).push(query);
      }
    }
    if (gained !== undefined) {
      for (const query of gained) query.runAddedHooks(entity);
    }
  }

  /** Despawn an Entity, then (recursively) its children in ascending id order. */
  #applyDespawnTree(state: EntityState): void {
    const id = state.entity.id;
    this.#applyDespawnOne(state);
    for (const child of this.#childrenOf(id)) {
      if (this.#states.get(child.entity.id) === child) this.#applyDespawnTree(child);
    }
  }

  /** Live Entities whose `parent.entity` is `id`, ascending by id. */
  #childrenOf(id: number): EntityState[] {
    const children: EntityState[] = [];
    for (const entity of this.#live) {
      const parent = entity.parent as { entity?: unknown } | undefined;
      if (parent !== undefined && parent.entity === id) {
        const state = this.#states.get(entity.id);
        if (state !== undefined) children.push(state);
      }
    }
    return children.sort((a, b) => a.entity.id - b.entity.id);
  }

  #applyDespawnOne(state: EntityState): void {
    const entity = state.entity;
    // Leave every Query first, then run the removed hooks (see #leaveAndRunRemovedHooks): changes
    // the hooks make to this Entity touch only its data, never membership.
    state.despawning = true;
    const leaving: QueryImpl<ComponentName>[] = [];
    for (const query of this.#queryList) {
      if (query.has(entity)) leaving.push(query);
    }
    for (const query of leaving) query.delete(entity);
    for (const query of leaving) query.runRemovedHooks(entity);
    if (this.#states.get(entity.id) !== state) return; // a hook despawned it already
    const last = this.#live.length - 1;
    if (state.index !== last) {
      const moved = this.#live[last];
      this.#live[state.index] = moved;
      const movedState = this.#states.get(moved.id);
      if (movedState !== undefined) movedState.index = state.index;
    }
    this.#live.pop();
    state.index = -1;
    this.#states.delete(entity.id);
    this.#pendingAdds.delete(entity.id);
  }
}
