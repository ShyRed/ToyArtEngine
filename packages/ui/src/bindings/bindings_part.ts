/**
 * The bindings part of the ui runtime (`createBindings`, M05 contract §3, §20.2): `ui.bind`,
 * `ui.cell`, the registry of live Bound Values that the flush evaluates in registration order, and
 * the per-label write counts automation reads.
 *
 * @module
 */

import { type ComponentName, getLogger, type Query, type QuerySpec } from "@toyart/core";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import {
  type BindOptions,
  type Bound,
  BoundValue,
  type QuerySelector,
  type Selector,
} from "./bound.ts";
import { createCell, type UiCell } from "./cell.ts";
import type { UiFramePart } from "./flush.ts";

/** The bindings part: bind, cell, and the flush hooks over every live Bound. */
export interface UiBindingsPart extends UiFramePart {
  bind<T>(selector: Selector<T>, options?: BindOptions<T>): Bound<T>;
  bind<T>(query: QuerySpec, selector: QuerySelector<T>, options?: BindOptions<T>): Bound<T>;
  cell<T>(initial: T, options?: { readonly label?: string }): UiCell<T>;
  /** Watcher calls of every Bound with this label (automation `boundWrites`); 0 when unknown. */
  boundWrites(label: string): number;
}

/** Creates the bindings part of one runtime. */
export function createBindings(deps: UiPartDeps): UiBindingsPart {
  const log = getLogger("ui");
  const world = deps.world;
  const live: BoundValue<unknown>[] = [];
  const queries = new Map<QuerySpec, Query<ComponentName>>();
  let flushing = false;
  /** A selector changed the World: check every Bound to name it (§3.1). */
  let hunting = false;
  let boundCount = 0;
  let cellCount = 0;

  const onError = (bound: BoundValue<unknown>, error: unknown) => {
    const reason = `threw: ${error instanceof Error ? error.message : String(error)}`;
    log.warn(uiErrors.uiSelectorFailed({ label: bound.label, reason }));
  };
  /** Bound Values already reported for changing the World (once per Bound). */
  const changedWorld = new WeakSet<BoundValue<unknown>>();
  const reportWorldChange = (bound: BoundValue<unknown>) => {
    if (changedWorld.has(bound)) return;
    changedWorld.add(bound);
    log.warn(uiErrors.uiSelectorFailed({ label: bound.label, reason: "changed the World" }));
  };
  const removeDisposed = () => {
    for (let i = live.length - 1; i >= 0; i--) if (live[i].disposed) live.splice(i, 1);
  };
  // Inside a flush the Bound only stops (its watchers no longer run); it leaves the list after
  // the write pass, so the loops over `live` never skip a neighbour.
  const onDispose = () => {
    if (!flushing) removeDisposed();
  };
  const queryOf = (spec: QuerySpec): Query<ComponentName> => {
    let query = queries.get(spec);
    if (query === undefined) {
      query = world.query(spec);
      queries.set(spec, query);
    }
    return query;
  };

  function bind<T>(
    first: Selector<T> | QuerySpec,
    second?: QuerySelector<T> | BindOptions<T>,
    third?: BindOptions<T>,
  ): Bound<T> {
    let select: Selector<T>;
    let options: BindOptions<T> | undefined;
    if (typeof first === "function") {
      select = first;
      options = second as BindOptions<T> | undefined;
    } else {
      const query = queryOf(first);
      const selector = second as QuerySelector<T>;
      select = (current) => selector(query, current);
      options = third;
    }
    boundCount += 1;
    const label = options?.label ?? `bound#${boundCount}`;
    const bound = new BoundValue<T>(
      select,
      world,
      label,
      options?.equals,
      onError as (bound: BoundValue<T>, error: unknown) => void,
      onDispose,
    );
    bound.fresh = flushing; // bound inside a flush: first evaluated in the next one
    live.push(bound as BoundValue<unknown>);
    return bound;
  }

  return {
    bind,
    cell<T>(initial: T, options?: { readonly label?: string }): UiCell<T> {
      cellCount += 1;
      return createCell(initial, options?.label ?? `cell#${cellCount}`);
    },
    boundWrites(label: string): number {
      let writes = 0;
      for (const bound of live) if (bound.label === label) writes += bound.writes;
      return writes;
    },
    evaluate(): void {
      flushing = true;
      // Outside a phase a spawn or despawn changes world.size at once, so a selector that changed
      // the World is caught (I4): a pass that changed the size turns on the per-Bound check, which
      // names the culprit in the next flush. Inside a phase core queues structural changes and
      // exposes no pending count, so the check cannot see them there (implementation note, §3.1).
      const outside = !world.isDeferring;
      const sizeBefore = outside ? world.size : 0;
      const perBound = outside && hunting;
      for (let i = 0; i < live.length; i++) {
        const bound = live[i];
        if (bound.fresh) bound.fresh = false; // bound before this flush started
        if (!perBound) {
          bound.evaluate();
          continue;
        }
        const size = world.size;
        bound.evaluate();
        if (world.size !== size) reportWorldChange(bound);
      }
      if (outside && world.size !== sizeBefore) hunting = true;
    },
    write(): void {
      try {
        for (let i = 0; i < live.length; i++) {
          const bound = live[i];
          // fresh: bound by a watcher of this flush; unchanged without pending immediate: skipped.
          if (!bound.fresh && (bound.changed || bound.pendingImmediate > 0)) bound.write();
        }
      } finally {
        flushing = false;
        removeDisposed();
      }
    },
    dispose(): void {
      for (const bound of [...live]) bound.dispose();
      queries.clear();
    },
  };
}
