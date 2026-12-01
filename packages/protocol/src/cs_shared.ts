/**
 * Helpers shared by the C# generators: type names, initializers and array helper names.
 *
 * @module
 */

import { canonicalType, type ResolvedField, type ResolvedType } from "./model.ts";

/** A struct or a message: both are field arrays on the wire. */
export interface CsRecord {
  readonly name: string;
  readonly doc: string;
  readonly fields: readonly ResolvedField[];
}

/** The C# type of a field. */
export function csType(type: ResolvedType): string {
  switch (type.kind) {
    case "bool":
      return "bool";
    case "int":
      return type.width === "int32" ? "int" : type.width === "uint32" ? "uint" : "long";
    case "float32":
      return "float";
    case "float64":
      return "double";
    case "string":
      return "string";
    case "bytes":
      return "byte[]";
    case "array":
      return `${csType(type.item)}[]`;
    case "optional":
      return `${csType(type.value)}?`;
    case "enum":
    case "struct":
      return type.name;
  }
}

/** `new T[length]`, with the brackets of nested arrays in the right place. */
export function arrayAllocation(item: ResolvedType): string {
  const type = csType(item);
  const bracket = type.indexOf("[");
  return bracket < 0
    ? `${type}[length]`
    : `${type.slice(0, bracket)}[length]${type.slice(bracket)}`;
}

/** The property initializer: non-null defaults for strings, bytes and arrays. */
export function initializer(type: ResolvedType): string {
  switch (type.kind) {
    case "string":
      return ' = "";';
    case "bytes":
      return " = Array.Empty<byte>();";
    case "array":
      return ` = Array.Empty<${csType(type.item)}>();`;
    case "struct":
      return " = null!;";
    default:
      return "";
  }
}

/** A PascalCase identifier for an array type with its limit, e.g. `ComponentBlobArray64`. */
export function helperName(type: ResolvedType & { kind: "array" }): string {
  const item = canonicalType(type.item).replace(/^(struct|enum):/, "").replace(
    /[^A-Za-z0-9]+(.)?/g,
    (_match, next: string | undefined) => (next ?? "").toUpperCase(),
  );
  return `${item[0].toUpperCase()}${item.slice(1)}Array${type.maxItems}`;
}

/** Drops trailing blank lines. */
export function trimBlank(lines: readonly string[]): string[] {
  const out = [...lines];
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/** Escapes text for an XML doc comment. */
export function xmlEscape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
