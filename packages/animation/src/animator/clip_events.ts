/**
 * Clip-time event detection (ANI-06, M04 §13.3 step 6): which of a clip's events the clock crossed
 * this Tick. Pure and allocation-free; the System emits the `animationEvent`s.
 *
 * An event at `timeS` fires when it lies in `(from, to]`; when the clock wrapped (a looping clip
 * passed its end), the window is `(from, end of clip]` followed by `[0, to]`, so the events come out
 * in time order.
 *
 * @module
 */

import type { CompiledClipEvents } from "./compiled_graph.ts";

/** Most events reported in one Tick (more are dropped; a clip this dense is a content bug). */
export const MAX_EVENTS_PER_TICK = 32;

/** The clock window of one Tick and the crossed events (indices into the clip's events). */
export class EventWindow {
  /** Clip time (s) before and after the Tick. */
  from = 0;
  to = 0;
  /** True when the clock passed the end of a looping clip and restarted. */
  wrapped = false;
  /** Number of crossed events in `indices`. */
  count = 0;
  readonly indices = new Int32Array(MAX_EVENTS_PER_TICK);
}

/** Fill `window.indices`/`count` with the events of `events` the window crossed, in time order. */
export function findCrossedEvents(events: CompiledClipEvents, window: EventWindow): void {
  const times = events.times;
  const from = window.from;
  const to = window.to;
  let count = 0;
  if (!window.wrapped) {
    for (let i = 0; i < times.length && count < MAX_EVENTS_PER_TICK; i++) {
      if (times[i] > from && times[i] <= to) window.indices[count++] = i;
    }
  } else {
    for (let i = 0; i < times.length && count < MAX_EVENTS_PER_TICK; i++) {
      if (times[i] > from) window.indices[count++] = i;
    }
    for (let i = 0; i < times.length && count < MAX_EVENTS_PER_TICK; i++) {
      if (times[i] <= to) window.indices[count++] = i;
    }
  }
  window.count = count;
}
