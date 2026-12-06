/**
 * The `signals` Resource's type (M16 contract §7): the named booleans of the current Level, cleared
 * when a Level loads and evaluated once per Tick by `kitSignals.evaluate`.
 *
 * @module
 */

/** Resource "signals": the Signals of the current Level. */
export interface Signals {
  /** The Signal's value; false for a name nothing drove yet. */
  get(name: string): boolean;
  /** Sets a Signal (Tick phases only); emits signalChanged when the value changes. TAE9038 for a bad name. */
  set(name: string, on: boolean): void;
  /** Increments whenever a Signal changes. */
  readonly version: number;
}
