/**
 * Transferable buffers of a generation result (M11 contract §7): every distinct `ArrayBuffer`
 * under typed arrays, so results move between threads without a copy.
 *
 * @module
 */

/** Every distinct ArrayBuffer referenced by a typed array or DataView inside `value`. */
export function collectTransferables(value: unknown): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const seen = new Set<object>();
  const visit = (node: unknown): void => {
    if (typeof node !== "object" || node === null || seen.has(node)) return;
    seen.add(node);
    if (ArrayBuffer.isView(node)) {
      if (node.buffer instanceof ArrayBuffer) buffers.add(node.buffer);
      return;
    }
    if (node instanceof ArrayBuffer) {
      buffers.add(node);
      return;
    }
    if (node instanceof Map) {
      for (const [key, entry] of node) {
        visit(key);
        visit(entry);
      }
      return;
    }
    const values = Array.isArray(node) || node instanceof Set ? node : Object.values(node);
    for (const entry of values) visit(entry);
  };
  visit(value);
  return [...buffers];
}
