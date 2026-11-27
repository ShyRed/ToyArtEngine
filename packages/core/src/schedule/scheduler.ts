/**
 * Schedule resolution (CORE-04): per-phase ordering from `after`/`before`/labels with Kahn's
 * algorithm, and the `describeSchedule()` table (§3.8 of the M01 contract).
 *
 * Reference resolution, per `after`/`before` entry of a System in phase P of Plugin X:
 *
 * 1. an exact full System name ("render.sync"): must be in phase P, else TAE1103;
 * 2. a label declared by any registered System: all its members in phase P (possibly none);
 * 3. the short name of a System in Plugin X ("move"): must be in phase P, else TAE1103;
 * 4. one of the {@link RESERVED_LABELS} that later milestones declare ("physicsWriteback"): a label
 *    with no members yet;
 * 5. anything else throws TAE1102 with did-you-mean.
 *
 * Members of the trailing label {@link PHASE_END_LABEL} run after every other System of their
 * phase, without those Systems naming them (render.snapshot uses it, so a Game's unordered postTick
 * System never runs after the snapshot).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import { didYouMean } from "../errors/did_you_mean.ts";
import { type Phase, PHASES } from "./phase.ts";
import type { SystemRecord } from "./registry.ts";

/**
 * Engine labels that may be referenced before any System declares them, so M01 code can write
 * `after: ["physicsWriteback"]` before M02 exists (overview §4 phase mapping).
 */
export const RESERVED_LABELS: readonly string[] = [
  "phaseEnd",
  "netReceive",
  "physics",
  "physicsWriteback",
  "animation",
  "netSend",
  "transformHierarchy",
];

/**
 * The trailing label: its members run after every System of the same phase that is not a member
 * (ties among members by their own ordering, then registration order). A non-member that declares
 * `after: ["phaseEnd"]` (or after a member) makes a cycle, TAE1101.
 */
export const PHASE_END_LABEL = "phaseEnd";

/** One row of the schedule table. */
export interface ScheduleRow {
  readonly phase: Phase;
  /** 1-based position within the phase. */
  readonly position: number;
  readonly system: string;
  readonly plugin: string;
  /** Declared `after` references as printed: full System names, or labels as written. */
  readonly after: readonly string[];
  /** Declared `before` references as printed. */
  readonly before: readonly string[];
}

/** The resolved execution order. */
export interface ResolvedSchedule {
  /** Every System, phase by phase in PHASES order, each phase in resolved order. */
  readonly order: readonly SystemRecord[];
  /** The Systems of each phase in resolved order. */
  readonly byPhase: Readonly<Record<Phase, readonly SystemRecord[]>>;
  /** Rows for {@link describeSchedule}, in `order`. */
  readonly rows: readonly ScheduleRow[];
}

/** How one reference resolved: its targets in the same phase and how the table prints it. */
interface ResolvedReference {
  readonly targets: readonly SystemRecord[];
  readonly display: string;
  /** True when the reference named a label. */
  readonly viaLabel: boolean;
}

/**
 * Resolve the order of every System. Throws TAE1102 (unknown reference), TAE1103 (reference to a
 * System in another phase) or TAE1101 (cycle). Deterministic: ties go to registration order.
 */
export function resolveSchedule(systems: readonly SystemRecord[]): ResolvedSchedule {
  const byName = new Map<string, SystemRecord>();
  const labelMembers = new Map<string, SystemRecord[]>();
  for (const system of systems) {
    byName.set(system.name, system);
    for (const label of system.labels) {
      const members = labelMembers.get(label);
      if (members === undefined) labelMembers.set(label, [system]);
      else members.push(system);
    }
  }

  const resolve = (system: SystemRecord, reference: string): ResolvedReference => {
    const exact = byName.get(reference);
    if (exact !== undefined) {
      assertSamePhase(system, exact, reference);
      return { targets: [exact], display: exact.name, viaLabel: false };
    }
    const members = labelMembers.get(reference);
    if (members !== undefined) {
      return {
        targets: members.filter((member) => member.phase === system.phase),
        display: reference,
        viaLabel: true,
      };
    }
    const sibling = byName.get(`${system.plugin}.${reference}`);
    if (sibling !== undefined) {
      assertSamePhase(system, sibling, reference);
      return { targets: [sibling], display: sibling.name, viaLabel: false };
    }
    if (RESERVED_LABELS.includes(reference)) {
      return { targets: [], display: reference, viaLabel: true };
    }
    const candidates = [
      ...systems.filter((other) => other.phase === system.phase).map((other) => other.name),
      ...labelMembers.keys(),
      ...systems.filter((other) => other.plugin === system.plugin).map((other) => other.key),
    ];
    throw coreErrors.unknownOrderReference({
      system: system.name,
      reference,
      candidates: didYouMean(reference, candidates),
    });
  };

  // Edges: "a after b" means b -> a; "a before b" means a -> b. A System that is a member of a label
  // it orders against gets no edge to itself; naming itself directly is a cycle.
  const successors = new Map<SystemRecord, Set<SystemRecord>>();
  const predecessors = new Map<SystemRecord, Set<SystemRecord>>();
  for (const system of systems) {
    successors.set(system, new Set());
    predecessors.set(system, new Set());
  }
  const addEdge = (from: SystemRecord, to: SystemRecord, viaLabel: boolean): void => {
    if (from === to) {
      if (viaLabel) return;
      throw coreErrors.systemOrderCycle({ phase: from.phase, cycle: [from.name, from.name] });
    }
    successors.get(from)!.add(to);
    predecessors.get(to)!.add(from);
  };

  const displays = new Map<SystemRecord, { after: string[]; before: string[] }>();
  for (const system of systems) {
    const display = { after: [] as string[], before: [] as string[] };
    for (const reference of system.after) {
      const resolved = resolve(system, reference);
      display.after.push(resolved.display);
      for (const target of resolved.targets) addEdge(target, system, resolved.viaLabel);
    }
    for (const reference of system.before) {
      const resolved = resolve(system, reference);
      display.before.push(resolved.display);
      for (const target of resolved.targets) addEdge(system, target, resolved.viaLabel);
    }
    displays.set(system, display);
  }
  for (const trailing of labelMembers.get(PHASE_END_LABEL) ?? []) {
    for (const other of systems) {
      if (other.phase === trailing.phase && !other.labels.includes(PHASE_END_LABEL)) {
        addEdge(other, trailing, true);
      }
    }
  }

  const byPhase = {} as Record<Phase, SystemRecord[]>;
  const order: SystemRecord[] = [];
  const rows: ScheduleRow[] = [];
  for (const phase of PHASES) {
    const members = systems.filter((system) => system.phase === phase);
    const sorted = sortPhase(phase, members, successors, predecessors);
    byPhase[phase] = sorted;
    sorted.forEach((system, index) => {
      order.push(system);
      const display = displays.get(system)!;
      rows.push({
        phase,
        position: index + 1,
        system: system.name,
        plugin: system.plugin,
        after: display.after,
        before: display.before,
      });
    });
  }
  return { order, byPhase, rows };
}

/** Throws TAE1103 when `target` runs in another phase than `system`. */
function assertSamePhase(system: SystemRecord, target: SystemRecord, reference: string): void {
  if (target.phase === system.phase) return;
  throw coreErrors.crossPhaseOrder({
    system: system.name,
    phase: system.phase,
    reference: target.name === reference ? reference : `${reference} (${target.name})`,
    referencePhase: target.phase,
  });
}

/** Kahn's algorithm over one phase; the ready set is ordered by registration index. */
function sortPhase(
  phase: Phase,
  members: readonly SystemRecord[],
  successors: ReadonlyMap<SystemRecord, ReadonlySet<SystemRecord>>,
  predecessors: ReadonlyMap<SystemRecord, ReadonlySet<SystemRecord>>,
): SystemRecord[] {
  const inDegree = new Map<SystemRecord, number>();
  for (const system of members) inDegree.set(system, predecessors.get(system)!.size);
  const remaining = new Set(members);
  const sorted: SystemRecord[] = [];
  while (remaining.size > 0) {
    let next: SystemRecord | undefined;
    for (const system of remaining) {
      if (inDegree.get(system) !== 0) continue;
      if (next === undefined || system.index < next.index) next = system;
    }
    if (next === undefined) {
      throw coreErrors.systemOrderCycle({ phase, cycle: findCycle(remaining, predecessors) });
    }
    remaining.delete(next);
    sorted.push(next);
    for (const successor of successors.get(next)!) {
      inDegree.set(successor, inDegree.get(successor)! - 1);
    }
  }
  return sorted;
}

/**
 * A cycle among `remaining` (where every System still has a remaining predecessor), as full names
 * in execution direction, starting at the System registered first and repeating it at the end:
 * ["a.x", "a.y", "a.x"].
 */
function findCycle(
  remaining: ReadonlySet<SystemRecord>,
  predecessors: ReadonlyMap<SystemRecord, ReadonlySet<SystemRecord>>,
): string[] {
  const lowestIndex = (candidates: Iterable<SystemRecord>): SystemRecord | undefined => {
    let lowest: SystemRecord | undefined;
    for (const candidate of candidates) {
      if (!remaining.has(candidate)) continue;
      if (lowest === undefined || candidate.index < lowest.index) lowest = candidate;
    }
    return lowest;
  };
  const walk: SystemRecord[] = [];
  const seenAt = new Map<SystemRecord, number>();
  let current = lowestIndex(remaining)!;
  while (!seenAt.has(current)) {
    seenAt.set(current, walk.length);
    walk.push(current);
    current = lowestIndex(predecessors.get(current)!)!;
  }
  // The walk follows predecessors, so reverse it to read in execution order, then rotate it to
  // start at the System registered first.
  const cycle = walk.slice(seenAt.get(current)!).reverse();
  const start = cycle.indexOf(lowestIndex(cycle)!);
  const names = [...cycle.slice(start), ...cycle.slice(0, start)].map((system) => system.name);
  names.push(names[0]);
  return names;
}

/** Minimum column widths of the schedule table: phase, #, system, plugin. */
const MIN_WIDTHS = [12, 3, 21, 11] as const;
const HEADER = ["phase", "#", "system", "plugin", "after / before"] as const;

/**
 * The schedule table (format asserted character for character by scheduler_test.ts):
 * columns phase, #, system, plugin, "after / before"; each column but the last is as wide as its
 * widest cell plus two spaces (minimum widths 12, 3, 21, 11); trailing spaces trimmed; every line
 * ends with "\n".
 */
export function describeSchedule(rows: readonly ScheduleRow[]): string {
  const cells: string[][] = [[...HEADER]];
  for (const row of rows) {
    cells.push([
      row.phase,
      String(row.position),
      row.system,
      row.plugin,
      orderingCell(row),
    ]);
  }
  const widths = MIN_WIDTHS.map((minimum, column) =>
    Math.max(minimum, ...cells.map((line) => line[column].length + 2))
  );
  let table = "";
  for (const line of cells) {
    let text = "";
    for (let column = 0; column < line.length; column++) {
      const cell = line[column];
      text += column < widths.length ? cell.padEnd(widths[column]) : cell;
    }
    table += `${text.trimEnd()}\n`;
  }
  return table;
}

/** "after a, b", "before c" or "after a, before c" (empty when nothing is declared). */
function orderingCell(row: ScheduleRow): string {
  const parts: string[] = [];
  if (row.after.length > 0) parts.push(`after ${row.after.join(", ")}`);
  if (row.before.length > 0) parts.push(`before ${row.before.join(", ")}`);
  return parts.join(", ");
}
