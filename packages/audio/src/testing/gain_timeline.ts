/**
 * A pure evaluator of `AudioParam` automation (the subset the audio runtime schedules): set,
 * linear and exponential ramps, `setTargetAtTime` and value curves. The fake context's params
 * record events into a {@link ParamTimeline}; tests read values at any time with
 * {@link ParamTimeline.valueAt}.
 *
 * @module
 */

/** One scheduled automation event. */
export type AutomationEvent =
  | { readonly type: "set"; readonly time: number; readonly value: number }
  | { readonly type: "linear"; readonly time: number; readonly value: number }
  | { readonly type: "exponential"; readonly time: number; readonly value: number }
  | {
    readonly type: "target";
    readonly time: number;
    readonly value: number;
    readonly timeConstant: number;
  }
  | {
    readonly type: "curve";
    readonly time: number;
    readonly duration: number;
    readonly values: readonly number[];
  };

/** The value of a `setTargetAtTime` curve `elapsed` seconds after it started at `from`. */
function targetValue(from: number, target: number, timeConstant: number, elapsed: number): number {
  if (timeConstant <= 0) return target;
  return target + (from - target) * Math.exp(-elapsed / timeConstant);
}

/** Linear interpolation inside a value curve at fraction `f` (0..1). */
function curveValue(values: readonly number[], f: number): number {
  if (values.length === 0) return 0;
  if (values.length === 1 || f <= 0) return values[0];
  if (f >= 1) return values[values.length - 1];
  const position = f * (values.length - 1);
  const index = Math.floor(position);
  const frac = position - index;
  return values[index] + (values[index + 1] - values[index]) * frac;
}

/** The time an event's effect ends (curves last `duration`). */
function eventEnd(event: AutomationEvent): number {
  return event.type === "curve" ? event.time + event.duration : event.time;
}

/** Sorted automation events of one param, with an evaluator. */
export class ParamTimeline {
  readonly #events: AutomationEvent[] = [];
  #initial: number;

  /** `initial` is the param's value before any event. */
  constructor(initial: number) {
    this.#initial = initial;
  }

  /** The events in time order. */
  get events(): readonly AutomationEvent[] {
    return this.#events;
  }

  /** Sets the value before any event (a `.value` write with no automation scheduled). */
  setInitial(value: number): void {
    this.#initial = value;
  }

  /** Inserts an event after every event at an earlier or equal time. */
  insert(event: AutomationEvent): void {
    let index = this.#events.length;
    while (index > 0 && this.#events[index - 1].time > event.time) index--;
    this.#events.splice(index, 0, event);
  }

  /** `cancelScheduledValues(time)`: removes every event at or after `time`. */
  cancelFrom(time: number): void {
    for (let i = this.#events.length - 1; i >= 0; i--) {
      if (this.#events[i].time >= time) this.#events.splice(i, 1);
    }
  }

  /** `cancelAndHoldAtTime(time)`: removes later events and holds the value the curve had at `time`. */
  cancelAndHold(time: number): void {
    const held = this.valueAt(time);
    this.cancelFrom(time);
    // A curve or ramp that spans `time` is cut there too.
    for (let i = this.#events.length - 1; i >= 0; i--) {
      if (eventEnd(this.#events[i]) > time) this.#events.splice(i, 1);
    }
    this.insert({ type: "set", time, value: held });
  }

  /** The param's value at `time` (seconds on the context clock). */
  valueAt(time: number): number {
    let value = this.#initial;
    let lastTime = 0;
    const events = this.#events;
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (event.type === "linear" || event.type === "exponential") {
        if (time < event.time) {
          const span = event.time - lastTime;
          const f = span <= 0 ? 1 : (time - lastTime) / span;
          if (event.type === "linear") return value + (event.value - value) * f;
          if (value <= 0 || event.value <= 0) return value;
          return value * Math.pow(event.value / value, f);
        }
        value = event.value;
        lastTime = event.time;
        continue;
      }
      if (event.time > time) break;
      if (event.type === "set") {
        value = event.value;
        lastTime = event.time;
      } else if (event.type === "target") {
        const nextTime = i + 1 < events.length ? events[i + 1].time : Infinity;
        if (time < nextTime) {
          return targetValue(value, event.value, event.timeConstant, time - event.time);
        }
        value = targetValue(value, event.value, event.timeConstant, nextTime - event.time);
        lastTime = nextTime;
      } else {
        const end = event.time + event.duration;
        if (time < end) return curveValue(event.values, (time - event.time) / event.duration);
        value = event.values[event.values.length - 1] ?? value;
        lastTime = end;
      }
    }
    return value;
  }
}
