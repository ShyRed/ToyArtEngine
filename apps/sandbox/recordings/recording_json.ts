/**
 * Writes Input Recordings as JSON in the layout `deno fmt` keeps unchanged: objects one key per
 * line, arrays of numbers on one line (`[29, 3]`), lists of entries one entry per line, small flat
 * objects inside lists on one line. So `deno task recordings` output passes `deno task fmt:check`
 * without a formatting step.
 *
 * @module
 */

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

const INDENT = "  ";

function isPrimitive(value: Json): boolean {
  return value === null || typeof value !== "object";
}

/** Flat: a primitive or an array of primitives. */
function isFlat(value: Json): boolean {
  return isPrimitive(value) || (Array.isArray(value) && value.every(isPrimitive));
}

function inline(value: Json): string {
  if (isPrimitive(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inline).join(", ")}]`;
  const entries = Object.entries(value as { readonly [key: string]: Json });
  if (entries.length === 0) return "{}";
  return `{ ${
    entries.map(([key, item]) => `${JSON.stringify(key)}: ${inline(item)}`).join(", ")
  } }`;
}

function format(value: Json, depth: number): string {
  if (isFlat(value)) return inline(value);
  const pad = INDENT.repeat(depth + 1);
  const close = INDENT.repeat(depth);
  if (Array.isArray(value)) {
    const items = value.map((item) => {
      const flatObject = !Array.isArray(item) && item !== null && typeof item === "object" &&
        Object.values(item as { readonly [key: string]: Json }).every(isFlat);
      return pad + (flatObject ? inline(item) : format(item, depth + 1));
    });
    return `[\n${items.join(",\n")}\n${close}]`;
  }
  const entries = Object.entries(value as { readonly [key: string]: Json });
  if (entries.length === 0) return "{}";
  const lines = entries.map(([key, item]) =>
    `${pad}${JSON.stringify(key)}: ${format(item, depth + 1)}`
  );
  return `{\n${lines.join(",\n")}\n${close}}`;
}

/** `recording` as JSON text with a trailing newline, in the `deno fmt` layout. */
export function formatRecordingJson(recording: unknown): string {
  return format(JSON.parse(JSON.stringify(recording)) as Json, 0) + "\n";
}
