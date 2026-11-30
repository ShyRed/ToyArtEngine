/**
 * The Selection (EDT-03, M08 §6.2): selected Stable IDs, the last one being the primary (the
 * inspector's Entity and the gizmo pivot). Not an undo step. Despawned uids drop out while they
 * are gone and come back when undo respawns them.
 *
 * @module
 */

import { computed, type ReadonlySignal, signal } from "@preact/signals";

/** The Stable IDs selected in the editor. */
export interface Selection {
  /** Selected Stable IDs; the last one is the primary (inspector, gizmo pivot). */
  readonly uids: ReadonlySignal<readonly string[]>;
  readonly primary: ReadonlySignal<string | null>;
  set(uids: readonly string[]): void;
  add(uids: readonly string[]): void;
  toggle(uid: string): void;
  clear(): void;
}

/** A Selection plus the session's liveness filter. */
export interface SelectionInternal extends Selection {
  /** Re-reads liveness (after each command): dead uids hide, respawned ones return. */
  refresh(): void;
}

/**
 * A Selection whose visible uids are the chosen ones that `isAlive` accepts. The chosen list keeps
 * despawned uids so undo brings them back; any explicit change drops the dead ones.
 */
export function createSelection(isAlive: (uid: string) => boolean = () => true): SelectionInternal {
  const chosen = signal<readonly string[]>([]);
  const version = signal(0);
  const uids = computed(() => {
    void version.value;
    return chosen.value.filter((uid) => isAlive(uid));
  });
  const unique = (list: readonly string[]) => {
    const out: string[] = [];
    for (const uid of list) {
      const at = out.indexOf(uid);
      if (at !== -1) out.splice(at, 1);
      out.push(uid);
    }
    return out;
  };
  return {
    uids,
    primary: computed(() => uids.value[uids.value.length - 1] ?? null),
    set(list) {
      chosen.value = unique(list.filter((uid) => isAlive(uid)));
    },
    add(list) {
      chosen.value = unique([...uids.value, ...list.filter((uid) => isAlive(uid))]);
    },
    toggle(uid) {
      const current = uids.value;
      chosen.value = current.includes(uid)
        ? current.filter((other) => other !== uid)
        : isAlive(uid)
        ? [...current, uid]
        : current;
    },
    clear() {
      chosen.value = [];
    },
    refresh() {
      version.value++;
    },
  };
}

/** How a viewport click changes the Selection (§6.2). */
export type ClickMode = "replace" | "add" | "toggle";

/** Shift adds, Ctrl (or Meta) toggles, otherwise replace. */
export function clickMode(
  event: { readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly metaKey?: boolean },
): ClickMode {
  if (event.ctrlKey || event.metaKey === true) return "toggle";
  if (event.shiftKey) return "add";
  return "replace";
}

/** Applies a click on `uid` (null: empty space) to the Selection. */
export function applyClick(selection: Selection, uid: string | null, mode: ClickMode): void {
  if (uid === null) {
    if (mode === "replace") selection.clear();
    return;
  }
  if (mode === "toggle") selection.toggle(uid);
  else if (mode === "add") selection.add([uid]);
  else selection.set([uid]);
}

/**
 * The uid a click on an Entity selects: Prefab instance children select their instance root
 * (the first segment of their Stable ID) unless Alt is held (§6.2). null for Entities without a
 * Stable ID (E6).
 */
export function selectableUid(
  entity: {
    readonly uid?: { readonly value: string };
    readonly prefabInstance?: { readonly path: string };
  },
  altKey: boolean,
): string | null {
  const uid = entity.uid?.value;
  if (uid === undefined || uid === "") return null;
  if (altKey) return uid;
  const path = entity.prefabInstance?.path ?? "";
  if (path !== "" && uid.includes("/")) return uid.split("/")[0];
  return uid;
}
