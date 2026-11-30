/**
 * The hierarchy panel's model (EDT-05, M08 §9): rows of Entities with a Stable ID, roots in
 * working-document order (new ones appended), children under `parent`, Prefab instances folded
 * into one node, uid-less Entities greyed at the end (E6). Search filters by name, Stable ID or
 * Component (`c:transform`). Pure, so the virtualised view only draws rows.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";

/** Row height of the virtualised list (TUNED). */
export const HIERARCHY_ROW_PX = 24;

/** One row of the hierarchy. */
export interface HierarchyRow {
  /** Stable ID; null for uid-less Entities (greyed, not selectable). */
  readonly uid: string | null;
  readonly entity: Entity;
  /** `name.value`, else the Stable ID, else "Entity <id>". */
  readonly label: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  /** A Prefab instance root (children folded unless expanded). */
  readonly instance: boolean;
  /** Inside a Prefab instance: the name is read-only (edited through overrides). */
  readonly readOnlyName: boolean;
  /** True when the row matched the search (ancestors of matches are shown unmarked). */
  readonly match: boolean;
}

/** Options of {@link hierarchyRows}. */
export interface HierarchyOptions {
  /** Root entry ids in working-document order. */
  readonly order: readonly string[];
  /** Expanded Stable IDs (Prefab instances and parents). Parents without an entry are expanded. */
  readonly expanded?: ReadonlySet<string>;
  readonly collapsed?: ReadonlySet<string>;
  readonly search?: string;
}

/** True when `entity` matches the search text. */
export function matchesSearch(entity: Entity, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (query === "") return true;
  if (query.startsWith("c:")) {
    const name = query.slice(2).trim();
    return Object.keys(entity).some((key) => key !== "id" && key.toLowerCase().includes(name));
  }
  const uid = entity.uid?.value?.toLowerCase() ?? "";
  const label = entity.name?.value?.toLowerCase() ?? "";
  return uid.includes(query) || label.includes(query);
}

/** The rows of the hierarchy. */
export function hierarchyRows(world: World, options: HierarchyOptions): HierarchyRow[] {
  const children = new Map<number, Entity[]>();
  const roots: Entity[] = [];
  const unnamed: Entity[] = [];
  for (const entity of world.entities) {
    if (entity.uid === undefined) {
      unnamed.push(entity);
      continue;
    }
    const parentId = entity.parent?.entity;
    const parent = parentId == null ? undefined : world.get(parentId);
    if (parent?.uid !== undefined) {
      const list = children.get(parent.id) ?? [];
      list.push(entity);
      children.set(parent.id, list);
    } else {
      roots.push(entity);
    }
  }
  const position = new Map(options.order.map((id, index) => [id, index]));
  roots.sort((a, b) => {
    const pa = position.get(a.uid!.value) ?? Infinity;
    const pb = position.get(b.uid!.value) ?? Infinity;
    return pa - pb || a.id - b.id;
  });
  for (const list of children.values()) list.sort((a, b) => a.id - b.id);
  const search = options.search ?? "";
  const searching = search.trim() !== "";
  const rows: HierarchyRow[] = [];

  const subtreeMatches = (entity: Entity): boolean =>
    matchesSearch(entity, search) || (children.get(entity.id) ?? []).some(subtreeMatches);

  const visit = (entity: Entity, depth: number, inInstance: boolean) => {
    if (searching && !subtreeMatches(entity)) return;
    const uid = entity.uid!.value;
    const kids = children.get(entity.id) ?? [];
    const instance = entity.prefabInstance !== undefined && entity.prefabInstance.path === "";
    const expanded = searching ||
      (instance ? options.expanded?.has(uid) === true : options.collapsed?.has(uid) !== true);
    rows.push({
      uid,
      entity,
      label: entity.name?.value || uid,
      depth,
      hasChildren: kids.length > 0,
      expanded,
      instance,
      readOnlyName: inInstance,
      match: searching && matchesSearch(entity, search),
    });
    if (!expanded) return;
    for (const child of kids) visit(child, depth + 1, inInstance || instance);
  };
  for (const root of roots) visit(root, 0, false);
  for (const entity of unnamed) {
    if (searching && !matchesSearch(entity, search)) continue;
    rows.push({
      uid: null,
      entity,
      label: entity.name?.value || `Entity ${entity.id}`,
      depth: 0,
      hasChildren: false,
      expanded: false,
      instance: false,
      readOnlyName: true,
      match: searching,
    });
  }
  return rows;
}

/** The rows to draw for a scroll position (one extra row above and below). */
export function visibleRange(
  scrollTop: number,
  viewportHeight: number,
  rowCount: number,
): { readonly start: number; readonly end: number } {
  const start = Math.max(0, Math.floor(scrollTop / HIERARCHY_ROW_PX) - 1);
  const end = Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / HIERARCHY_ROW_PX) + 1);
  return { start, end: Math.max(start, end) };
}
