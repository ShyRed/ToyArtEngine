/**
 * Imported mesh LOD groups (REN-19, M13 contract §10.2): a glTF node named `<name>_LOD1` or
 * `<name>_LOD2` is a level of detail of its sibling `<name>` (same parent) and is never drawn
 * together with it. Works on any object tree with `name`, `visible` and `children` (three's
 * `Object3D`), so it is three-free and testable.
 *
 * - A LOD node without a base sibling is not a level: it stays an ordinary node.
 * - A missing level falls back to the next finer one that exists (LOD2 alone: base, base, LOD2).
 *
 * @module
 */

/** The members LOD grouping reads and writes. */
export interface LodNode {
  readonly name: string;
  visible: boolean;
  readonly children: readonly LodNode[];
}

/** One base node and its LOD levels (index 0 = the base; null = no such level). */
export interface LodGroup {
  readonly levels: readonly [LodNode, LodNode | null, LodNode | null];
}

/** A model instance's LOD groups and the level drawn now. */
export interface LodState {
  readonly groups: readonly LodGroup[];
  level: number;
}

const LOD_NAME = /^(.+)_LOD([12])$/;

/** The LOD groups under `root` (depth first, in child order). */
export function findLodGroups(root: LodNode): LodGroup[] {
  const groups: LodGroup[] = [];
  const visit = (node: LodNode) => {
    const children = node.children ?? [];
    const byName = new Map<string, LodNode>();
    for (const child of children) if (!byName.has(child.name)) byName.set(child.name, child);
    const levels = new Map<LodNode, [LodNode, LodNode | null, LodNode | null]>();
    for (const child of children) {
      const match = LOD_NAME.exec(child.name);
      if (match === null) continue;
      const base = byName.get(match[1]);
      if (base === undefined || LOD_NAME.test(base.name)) continue;
      let entry = levels.get(base);
      if (entry === undefined) levels.set(base, entry = [base, null, null]);
      const index = Number(match[2]) as 1 | 2;
      if (entry[index] === null) entry[index] = child;
    }
    for (const entry of levels.values()) groups.push({ levels: entry });
    for (const child of children) visit(child);
  };
  visit(root);
  return groups;
}

/** The node a group draws at `level`: that level, else the next finer one that exists. */
export function drawnLevelNode(group: LodGroup, level: number): LodNode {
  for (let index = Math.min(2, Math.max(0, level)); index > 0; index--) {
    const node = group.levels[index];
    if (node !== null) return node;
  }
  return group.levels[0];
}

/** Shows exactly one node per group: the one {@link drawnLevelNode} picks for `level`. */
export function applyLodLevel(groups: readonly LodGroup[], level: number): void {
  for (const group of groups) {
    const shown = drawnLevelNode(group, level);
    for (const node of group.levels) if (node !== null) node.visible = node === shown;
  }
}

/** Finds the groups of an instance and shows level 0 (LOD nodes hidden). */
export function createLodState(root: LodNode): LodState {
  const groups = findLodGroups(root);
  applyLodLevel(groups, 0);
  return { groups, level: 0 };
}
