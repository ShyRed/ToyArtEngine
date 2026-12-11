/**
 * Long Frames (PERF-18; M23 contract §7): the {@link LongFrame} record, its {@link LongFrameCause}
 * and the {@link LONG_FRAME_MS} threshold. A Long Frame is a worked Frame whose duration (from one
 * Frame's start to the next's) is over {@link LONG_FRAME_MS}; `game.profiler.longFrames()` returns
 * the last ones while the profiler is enabled, recorded into the preallocated {@link LongFrameRing}
 * by the Simulation profiler (`system_profiler.ts`).
 *
 * @module
 */

/** Why the engine thinks a Frame was long (M23 §7.2). */
export type LongFrameCause =
  /** One System took at least half the Frame. */
  | "system"
  /** Render CPU took at least half the Frame. */
  | "render"
  /** A Work Queue completed work in this Frame and neither of the above holds. */
  | "work"
  /** The engine's measured time is under half the Frame: GC, the browser or other scripts. */
  | "outside";

/** One Long Frame as the engine saw it (M23 §7.2). */
export interface LongFrame {
  /** The worked Frame counter. */
  readonly frame: number;
  /** `performance.now()` at the Frame's start, ms. */
  readonly startMs: number;
  /** The Frame's duration, from its start to the next Frame's start, ms. */
  readonly frameMs: number;
  /** Time spent running Systems in this Frame, ms. */
  readonly simulationMs: number;
  /** Render CPU time of this Frame, ms. */
  readonly renderCpuMs: number;
  /** The slowest System of the Frame, or null. */
  readonly topSystem: { readonly name: string; readonly ms: number } | null;
  /** Work Queues whose `completed()` advanced in this Frame. */
  readonly work: readonly string[];
  /** Why the engine thinks the Frame was long. */
  readonly cause: LongFrameCause;
}

/**
 * The Long Frame threshold, ms: a worked Frame longer than this is a Long Frame. Equals
 * `limits.frame.longFrameMs` of the Budget File (`tools/perf/budgets.json`).
 */
export const LONG_FRAME_MS = 50;

/** How many Long Frames `game.profiler.longFrames()` keeps (M23 §7.2). */
export const LONG_FRAME_RING = 64;

/** How many Work Queue names one Long Frame keeps (more are dropped). */
export const LONG_FRAME_MAX_WORK = 16;

/**
 * Slots of {@link LongFrameRing.next}: the number fields of the Long Frame being recorded. Typed
 * slots, so the per-Frame path passes no fractional number through a call.
 */
export const LONG_FRAME_FIELD = {
  frame: 0,
  startMs: 1,
  frameMs: 2,
  simulationMs: 3,
  renderCpuMs: 4,
  /** The slowest System's ms (read only when {@link LongFrameRing.nextTopSystem} is set). */
  topSystemMs: 5,
} as const;

const FIELD_COUNT = 6;

/** The causes by index (the ring stores the index). */
const CAUSES: readonly LongFrameCause[] = ["system", "render", "work", "outside"];

/**
 * The cause of a Long Frame (M23 §7.2), as an index into {@link CAUSES}. In order: one System took
 * at least half the Frame (`system`); render CPU did (`render`); a Work Queue completed work
 * (`work`); the engine's measured time (simulation plus render CPU) is under half the Frame
 * (`outside`). When none holds, the engine spent at least half the Frame spread over several
 * Systems: `render` when render CPU is the larger part, else `system`.
 */
function causeIndex(fields: Float64Array, hasTopSystem: boolean, workCount: number): number {
  const half = fields[LONG_FRAME_FIELD.frameMs] / 2;
  const simulation = fields[LONG_FRAME_FIELD.simulationMs];
  const render = fields[LONG_FRAME_FIELD.renderCpuMs];
  if (hasTopSystem && fields[LONG_FRAME_FIELD.topSystemMs] >= half) return 0;
  if (render >= half) return 1;
  if (workCount > 0) return 2;
  if (simulation + render < half) return 3;
  return render >= simulation ? 1 : 0;
}

/**
 * The last {@link LONG_FRAME_RING} Long Frames in a preallocated ring (M23 §7.2, I4). Recording
 * allocates nothing: the caller fills {@link LongFrameRing.next}, sets
 * {@link LongFrameRing.nextTopSystem}, calls {@link LongFrameRing.addWork} per Work Queue, then
 * {@link LongFrameRing.commit}, which classifies the cause and copies the Frame into the ring.
 * {@link LongFrameRing.toArray} is the only allocation (copies, oldest first).
 */
export class LongFrameRing {
  /** The number fields of the Frame being recorded, by {@link LONG_FRAME_FIELD} slot. */
  readonly next: Float64Array = new Float64Array(FIELD_COUNT);
  /** The slowest System of the Frame being recorded, or null. */
  nextTopSystem: string | null = null;

  readonly #nextWork: string[] = new Array<string>(LONG_FRAME_MAX_WORK).fill("");
  #nextWorkCount = 0;
  readonly #fields = new Float64Array(FIELD_COUNT * LONG_FRAME_RING);
  readonly #topSystems: (string | null)[] = new Array<string | null>(LONG_FRAME_RING).fill(null);
  readonly #work: string[] = new Array<string>(LONG_FRAME_MAX_WORK * LONG_FRAME_RING).fill("");
  readonly #workCounts = new Uint8Array(LONG_FRAME_RING);
  readonly #causes = new Uint8Array(LONG_FRAME_RING);
  /** Frames committed since the last clear (the next slot is `committed mod LONG_FRAME_RING`). */
  #committed = 0;

  /** Long Frames held now (at most {@link LONG_FRAME_RING}). */
  get size(): number {
    return Math.min(this.#committed, LONG_FRAME_RING);
  }

  /** Adds a Work Queue that completed work in the Frame being recorded (beyond the cap: dropped). */
  addWork(name: string): void {
    if (this.#nextWorkCount < LONG_FRAME_MAX_WORK) this.#nextWork[this.#nextWorkCount++] = name;
  }

  /** Classifies the Frame being recorded, copies it into the ring and resets the next record. */
  commit(): void {
    const slot = this.#committed % LONG_FRAME_RING;
    const count = this.#nextWorkCount;
    this.#fields.set(this.next, slot * FIELD_COUNT);
    this.#topSystems[slot] = this.nextTopSystem;
    for (let i = 0; i < count; i++) this.#work[slot * LONG_FRAME_MAX_WORK + i] = this.#nextWork[i];
    this.#workCounts[slot] = count;
    this.#causes[slot] = causeIndex(this.next, this.nextTopSystem !== null, count);
    this.#committed++;
    this.next.fill(0);
    this.nextTopSystem = null;
    this.#nextWorkCount = 0;
  }

  /** Forgets every Long Frame and the record in progress. */
  clear(): void {
    this.#committed = 0;
    this.#topSystems.fill(null);
    this.next.fill(0);
    this.nextTopSystem = null;
    this.#nextWorkCount = 0;
  }

  /** The held Long Frames, oldest first (new objects; not for per-Frame use). */
  toArray(): LongFrame[] {
    const size = this.size;
    const first = this.#committed - size;
    const frames: LongFrame[] = [];
    for (let i = 0; i < size; i++) frames.push(this.#read((first + i) % LONG_FRAME_RING));
    return frames;
  }

  #read(slot: number): LongFrame {
    const at = slot * FIELD_COUNT;
    const fields = this.#fields;
    const name = this.#topSystems[slot];
    const workStart = slot * LONG_FRAME_MAX_WORK;
    return {
      frame: fields[at + LONG_FRAME_FIELD.frame],
      startMs: fields[at + LONG_FRAME_FIELD.startMs],
      frameMs: fields[at + LONG_FRAME_FIELD.frameMs],
      simulationMs: fields[at + LONG_FRAME_FIELD.simulationMs],
      renderCpuMs: fields[at + LONG_FRAME_FIELD.renderCpuMs],
      topSystem: name === null ? null : { name, ms: fields[at + LONG_FRAME_FIELD.topSystemMs] },
      work: this.#work.slice(workStart, workStart + this.#workCounts[slot]),
      cause: CAUSES[this.#causes[slot]],
    };
  }
}
