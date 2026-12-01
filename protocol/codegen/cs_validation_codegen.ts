/**
 * Writes the C# `ProtocolValidation` class: string, bytes and array lengths, integer ranges, enum
 * values and required structs, returning `<path>: <rule>` (M09 contract §4.3).
 *
 * @module
 */

import {
  INT_RANGES,
  pascalCase,
  type ProtocolModel,
  type ResolvedType,
} from "../../packages/protocol/src/model.ts";
import { type CsRecord, trimBlank } from "../../packages/protocol/src/cs_shared.ts";

/** Writes `ProtocolValidation`. */
export class CsValidationGenerator {
  readonly #model: ProtocolModel;
  #uid = 0;

  constructor(model: ProtocolModel) {
    this.#model = model;
  }

  // ---- Validation ----------------------------------------------------------------------------

  generate(): string[] {
    const model = this.#model;
    const records: CsRecord[] = [...model.structs, ...model.messages];
    const lines = [
      "/// <summary>The schema's limits: string, bytes and array lengths, integer ranges, enum values, required structs.</summary>",
      "public static class ProtocolValidation",
      "{",
      '    /// <summary>Null when <paramref name="message"/> is valid, else <c>&lt;path&gt;: &lt;rule&gt;</c>.</summary>',
      "    public static string? Validate(IProtocolMessage message) => message switch",
      "    {",
      ...model.messages.map((m) =>
        `        ${m.name} value => Prefix("${m.name}", Check${m.name}(value)),`
      ),
      '        null => "message: required",',
      '        _ => "message: unknown type " + message.GetType().Name,',
      "    };",
      "",
      '    /// <summary>Throws <see cref="ProtocolMessageException"/> when <paramref name="message"/> is invalid.</summary>',
      "    public static void ThrowIfInvalid(IProtocolMessage message)",
      "    {",
      "        if (Validate(message) is { } problem)",
      "        {",
      '            int split = problem.IndexOf(": ", StringComparison.Ordinal);',
      "            throw split < 0",
      '                ? new ProtocolMessageException("", problem)',
      "                : new ProtocolMessageException(problem[..split], problem[(split + 2)..]);",
      "        }",
      "    }",
      "",
      "    private static string? Prefix(string head, string? inner) => inner is null ? null : Nest(head, inner);",
      "",
      "    private static string Nest(string head, string inner) => inner.StartsWith('[') ? head + inner : head + \".\" + inner;",
    ];
    for (const record of records) {
      lines.push(
        "",
        `    private static string? Check${record.name}(${record.name} value)`,
        "    {",
      );
      for (const field of record.fields) {
        const prop = `value.${pascalCase(field.name)}`;
        lines.push(
          ...this.#checkStatements(field.type, prop, `"${field.name}"`, 0).map((l) =>
            `        ${l}`
          ),
        );
      }
      lines.push("        return null;", "    }");
    }
    lines.push("}");
    return lines;
  }

  /** Statements returning `<path>: <rule>` on failure. `path` is a C# string expression. */
  #checkStatements(type: ResolvedType, expr: string, path: string, depth: number): string[] {
    const fail = (rule: string) => `return ${path} + ": " + ${rule};`;
    switch (type.kind) {
      case "bool":
      case "float32":
      case "float64":
        return [];
      case "int": {
        const range = INT_RANGES[type.width];
        if (type.min === range.min && type.max === range.max && type.width !== "int64") return [];
        const suffix = type.width === "uint32" ? "u" : type.width === "int64" ? "L" : "";
        return [
          `if (${expr} < ${type.min}${suffix} || ${expr} > ${type.max}${suffix})`,
          "{",
          `    ${fail(`${expr} + " is outside ${type.min}..${type.max}"`)}`,
          "}",
          "",
        ];
      }
      case "string":
        return [
          `if (${expr} is null)`,
          "{",
          `    ${fail('"required"')}`,
          "}",
          "",
          `if (${expr}.Length > ${type.maxLength})`,
          "{",
          `    ${fail(`"string of " + ${expr}.Length + " characters exceeds ${type.maxLength}"`)}`,
          "}",
          "",
        ];
      case "bytes":
        return [
          `if (${expr} is null)`,
          "{",
          `    ${fail('"required"')}`,
          "}",
          "",
          `if (${expr}.Length > ${type.maxBytes})`,
          "{",
          `    ${fail(`${expr}.Length + " bytes exceed the limit of ${type.maxBytes}"`)}`,
          "}",
          "",
        ];
      case "enum": {
        const count = this.#model.enums.find((e) => e.name === type.name)!.values.length;
        return [
          `if ((int)${expr} < 0 || (int)${expr} > ${count - 1})`,
          "{",
          `    ${fail(`(int)${expr} + " is not a ${type.name} value"`)}`,
          "}",
          "",
        ];
      }
      case "struct":
        return [
          `if (${expr} is null)`,
          "{",
          `    ${fail('"required struct is missing"')}`,
          "}",
          "",
          `if (Check${type.name}(${expr}) is { } problem${this.#uid})`,
          "{",
          `    return Nest(${path}, problem${this.#uid++});`,
          "}",
          "",
        ];
      case "optional": {
        const name = `present${this.#uid++}`;
        const inner = this.#checkStatements(type.value, name, path, depth + 1);
        if (inner.length === 0) return [];
        return [`if (${expr} is { } ${name})`, "{", ...inner.map((l) => `    ${l}`), "}", ""];
      }
      case "array": {
        const i = `i${depth}`;
        const item = this.#checkStatements(
          type.item,
          `${expr}[${i}]`,
          `${path} + "[" + ${i} + "]"`,
          depth + 1,
        );
        const lines = [
          `if (${expr} is null)`,
          "{",
          `    ${fail('"required"')}`,
          "}",
          "",
          `if (${expr}.Length > ${type.maxItems})`,
          "{",
          `    ${fail(`${expr}.Length + " items exceed the limit of ${type.maxItems}"`)}`,
          "}",
          "",
        ];
        if (item.length > 0) {
          lines.push(
            `for (int ${i} = 0; ${i} < ${expr}.Length; ${i}++)`,
            "{",
            ...trimBlank(item).map((l) => (l === "" ? "" : `    ${l}`)),
            "}",
            "",
          );
        }
        return lines;
      }
    }
  }
}
