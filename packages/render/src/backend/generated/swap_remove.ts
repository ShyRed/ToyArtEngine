/**
 * Removing an item from an unordered list in O(1) after its lookup: the per-Frame loops of
 * generated content walk plain arrays kept next to their Maps, since an index loop over an array
 * never allocates (a Map iterator can, outside optimized code).
 *
 * @module
 */

/** Removes `item` from `list` by moving the last element into its place; false when absent. */
export function swapRemove<T>(list: T[], item: T): boolean {
  const index = list.indexOf(item);
  if (index < 0) return false;
  const last = list.pop()!;
  if (index < list.length) list[index] = last;
  return true;
}
