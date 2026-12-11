/**
 * Human labels of the built-in Editor Commands (M22 §11): what the History panel, the undo and
 * redo tooltips and the palette's Edit entries show ("Move 3 Entities", "Rename Entity to Crate",
 * "Set transform.position"). Every built-in command factory takes its label from here;
 * `command_labels_test.ts` runs each factory and rejects empty or identifier-like labels.
 *
 * @module
 */

/** "Entity" or "<n> Entities". */
export function entityCount(count: number): string {
  return count === 1 ? "Entity" : `${count} Entities`;
}

/** The labels, by command kind. */
export const commandLabels = {
  /** A gizmo drag: "Move Entity", "Rotate 3 Entities". */
  transform: (tool: "move" | "rotate" | "scale", count: number): string =>
    `${tool === "move" ? "Move" : tool === "rotate" ? "Rotate" : "Scale"} ${entityCount(count)}`,
  spawn: (count: number): string => `Spawn ${entityCount(count)}`,
  duplicate: (count: number): string => `Duplicate ${entityCount(count)}`,
  despawn: (count: number): string => `Delete ${entityCount(count)}`,
  rename: (name: string): string => `Rename Entity to ${name}`,
  reparent: (toParent: boolean): string => toParent ? "Parent Entity" : "Unparent Entity",
  reorder: (): string => "Reorder Entity",
  levelSettings: (): string => "Change Level Settings",
  /** One field on `count` Entities: "Set transform.position" / "… on 3 Entities". */
  setField: (component: string, path: string, count = 1): string =>
    count === 1 ? `Set ${component}.${path}` : `Set ${component}.${path} on ${count} Entities`,
  resetField: (component: string, path: string): string => `Reset ${component}.${path}`,
  setComponent: (component: string): string => `Set ${component}`,
  removeComponent: (component: string): string => `Remove ${component}`,
  addComponent: (component: string): string => `Add ${component}`,
  placeAsset: (asset: string): string => `Place ${asset}`,
  addKitGrid: (): string => "Add Kit Grid",
  paintKitPieces: (): string => "Paint Kit Pieces",
  addGrassField: (): string => "Add Grass Field",
  paintGrass: (erase: boolean): string => erase ? "Erase Grass" : "Paint Grass",
  /** Reverting a Prefab instance's overrides, named after its Prefab (not its Stable ID). */
  revertPrefab: (prefab: string): string => `Revert ${prefab} Overrides`,
  /** Creating a Prefab from the selection, named after the new Prefab. */
  createPrefab: (prefab: string): string => `Create Prefab ${prefab}`,
  groupSelection: (count: number): string => `Group ${entityCount(count)}`,
  /** Merging a Level document from the server into the Edit State. */
  mergeLevel: (level: string): string => `Merge Level ${level}`,
  resizeCollider: (): string => "Resize Collider",
  changeStyle: (): string => "Change Style",
  /** A Level Recipe override in the Generation section: "Set Level Recipe terrain.height". */
  levelRecipeOverride: (key: string): string => `Set Level Recipe ${key}`,
  /** A Recipe override in the inspector: "Set Recipe Override decor.density". */
  recipeOverride: (key: string): string => `Set Recipe Override ${key}`,
} as const;

/**
 * True when `label` reads like code instead of words: empty, a factory or variable name
 * (`setField`, `spawnEntitiesCommand`), or a stringified value (`undefined`, `[object Object]`).
 */
export function isIdentifierLike(label: string): boolean {
  if (label.trim() === "") return true;
  if (/\b(?:undefined|null|NaN)\b|\[object /.test(label)) return true;
  // A verb glued to a capitalised word is a function name: setField, despawnEntities, runCommand.
  return /\b(?:set|get|add|remove|spawn|despawn|rename|reparent|reorder|run|apply|make)[A-Z]\w*/
    .test(label) || /Command\b/.test(label);
}
