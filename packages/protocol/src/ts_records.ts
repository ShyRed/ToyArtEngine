/**
 * The TS code of one record (a struct, a message or a Game payload), shared by the engine codegen
 * (`protocol.g.ts`) and the Game codegen (`game_protocol.g.ts`): the MessagePack writer and reader,
 * the validator, the JSON writer and reader, and the array helpers they need.
 *
 * Every call of a runtime helper (`takeNil`, `checkInt`, `withPathSegment`, …, the functions of
 * `@toyart/net`'s `protocolRuntime`) is written with `prefix` in front: `""` when the file imports
 * the helpers by name (the engine), `"rt."` when it imports the namespace (Games).
 *
 * @module
 */

import { canonicalType, lowerFirst, type ResolvedField, type ResolvedType } from "./model.ts";

/** A struct, a message or a payload: all are field arrays on the wire. */
export interface TsRecord {
  readonly name: string;
  readonly doc: string;
  readonly fields: readonly ResolvedField[];
}

/** Writes the per-record functions; collects the array helpers they use. */
export class TsRecordCode {
  readonly #rt: string;
  /** Helper functions for array types, keyed by name (emitted once each). */
  readonly #helpers = new Map<string, string>();

  /** `prefix` goes in front of every runtime helper call (see the module doc). */
  constructor(prefix: string) {
    this.#rt = prefix;
  }

  /** The array helpers used so far, one function each. */
  helpers(): string[] {
    return [...this.#helpers.values()].flatMap((helper) => [helper, ""]);
  }

  /** `interface Name { … }` with the doc comment. */
  declaration(record: TsRecord, exported = true): string[] {
    return [
      `/** ${record.doc} */`,
      `${exported ? "export " : ""}interface ${record.name} {`,
      ...record.fields.map((field) => `  ${field.name}: ${tsType(field.type)};`),
      "}",
      "",
    ];
  }

  /** `function writeName(writer, value)`. */
  writer(record: TsRecord): string[] {
    const body = record.fields.flatMap((f) =>
      this.#writeStatements(f.type, `value.${f.name}`, 0).map((line) => `  ${line}`)
    );
    return [
      `function write${record.name}(writer: MessagePackWriter, value: ${record.name}): void {`,
      `  writer.writeArrayHeader(${record.fields.length});`,
      ...body,
      "}",
      "",
    ];
  }

  /** `function readName(reader)`: fewer fields take defaults, more are skipped. */
  reader(record: TsRecord): string[] {
    const rt = this.#rt;
    const lines = [
      `function read${record.name}(reader: MessagePackReader): ${record.name} {`,
      "  const count = reader.readArrayHeader();",
      '  let at = "";',
      "  try {",
    ];
    record.fields.forEach((field, index) => {
      lines.push(
        `    at = "${field.name}";`,
        `    const v${index} = count > ${index} ? ${this.#readExpression(field.type)} : ${
          defaultExpression(field.type, "reader.offset", rt)
        };`,
      );
    });
    lines.push(
      '    at = "";',
      `    for (let extra = ${record.fields.length}; extra < count; extra++) reader.skip();`,
      "    reader.endContainer();",
      "    return {",
      ...record.fields.map((f, i) => `      ${f.name}: v${i},`),
      "    };",
      "  } catch (error) {",
      `    throw ${rt}withPathSegment(error, at);`,
      "  }",
      "}",
      "",
    );
    return lines;
  }

  /** `function checkName(value)`: every limit of the schema. */
  validator(record: TsRecord): string[] {
    const rt = this.#rt;
    const lines = [
      `function check${record.name}(value: ${record.name}): void {`,
      `  ${rt}checkObject(value);`,
      '  let at = "";',
      "  try {",
    ];
    for (const field of record.fields) {
      lines.push(`    at = "${field.name}";`);
      lines.push(
        ...this.#checkStatements(field.type, `value.${field.name}`, 0).map((l) => `    ${l}`),
      );
    }
    lines.push(
      "  } catch (error) {",
      `    throw ${rt}withPathSegment(error, at);`,
      "  }",
      "}",
      "",
    );
    return lines;
  }

  /** `function toJsonName(value)`: the JSON debug form (named fields, base64 bytes). */
  toJson(record: TsRecord): string[] {
    return [
      `function toJson${record.name}(value: ${record.name}): Record<string, unknown> {`,
      "  return {",
      ...record.fields.map((f) => `    ${f.name}: ${toJsonExpression(f.type, `value.${f.name}`)},`),
      "  };",
      "}",
      "",
    ];
  }

  /** `function fromJsonName(json)`: missing fields take defaults; validation is separate. */
  fromJson(record: TsRecord): string[] {
    const rt = this.#rt;
    const lines = [
      `function fromJson${record.name}(json: unknown): ${record.name} {`,
      `  const object = ${rt}jsonObject(json);`,
      '  let at = "";',
      "  try {",
    ];
    record.fields.forEach((field, index) => {
      const read = `${rt}jsonField(object, "${field.name}")`;
      lines.push(
        `    at = "${field.name}";`,
        `    const j${index} = ${read};`,
        `    const v${index} = j${index} === undefined ? ${
          defaultExpression(field.type, "null", rt)
        } : ${this.#fromJsonExpression(field.type, `j${index}`)};`,
      );
    });
    lines.push(
      "    return {",
      ...record.fields.map((f, i) => `      ${f.name}: v${i},`),
      "    };",
      "  } catch (error) {",
      `    throw ${rt}withPathSegment(error, at);`,
      "  }",
      "}",
      "",
    );
    return lines;
  }

  // ---- Per-type code -------------------------------------------------------------------------

  #writeStatements(type: ResolvedType, expr: string, depth: number): string[] {
    switch (type.kind) {
      case "bool":
        return [`writer.writeBool(${expr});`];
      case "int":
        return [`writer.writeInt(${expr});`];
      case "float32":
        return [`writer.writeFloat32(${expr});`];
      case "float64":
        return [`writer.writeFloat64(${expr});`];
      case "string":
        return [`writer.writeString(${expr});`];
      case "bytes":
        return [`writer.writeBytes(${expr});`];
      case "enum":
        return [`writer.writeInt(${lowerFirst(type.name)}Index[${expr}]);`];
      case "struct":
        return [`write${type.name}(writer, ${expr});`];
      case "optional":
        return [
          `if (${expr} == null) writer.writeNil();`,
          "else {",
          ...this.#writeStatements(type.value, expr, depth).map((l) => `  ${l}`),
          "}",
        ];
      case "array": {
        const items = `items${depth}`;
        const i = `i${depth}`;
        return [
          "{",
          `  const ${items} = ${expr};`,
          `  writer.writeArrayHeader(${items}.length);`,
          `  for (let ${i} = 0; ${i} < ${items}.length; ${i}++) {`,
          ...this.#writeStatements(type.item, `${items}[${i}]`, depth + 1).map((l) => `    ${l}`),
          "  }",
          "}",
        ];
      }
    }
  }

  #checkStatements(type: ResolvedType, expr: string, depth: number): string[] {
    const rt = this.#rt;
    switch (type.kind) {
      case "bool":
        return [`${rt}checkBool(${expr});`];
      case "int":
        return [`${rt}checkInt(${expr}, ${type.min}, ${type.max});`];
      case "float32":
      case "float64":
        return [`${rt}checkNumber(${expr});`];
      case "string":
        return [`${rt}checkString(${expr}, ${type.maxLength});`];
      case "bytes":
        return [`${rt}checkBytes(${expr}, ${type.maxBytes});`];
      case "enum":
        return [`${rt}checkEnum(${expr}, ${lowerFirst(type.name)}Index);`];
      case "struct":
        return [`check${type.name}(${expr});`];
      case "optional":
        return [
          `if (${expr} != null) {`,
          ...this.#checkStatements(type.value, expr, depth).map((l) => `  ${l}`),
          "}",
        ];
      case "array": {
        const items = `items${depth}`;
        const i = `i${depth}`;
        return [
          "{",
          `  const ${items} = ${expr};`,
          `  const length${depth} = ${rt}checkArray(${items}, ${type.maxItems});`,
          `  for (let ${i} = 0; ${i} < length${depth}; ${i}++) {`,
          "    try {",
          ...this.#checkStatements(type.item, `${items}[${i}]`, depth + 1).map((l) => `      ${l}`),
          "    } catch (error) {",
          `      throw ${rt}withPathSegment(error, ${i});`,
          "    }",
          "  }",
          "}",
        ];
      }
    }
  }

  #readExpression(type: ResolvedType): string {
    const rt = this.#rt;
    switch (type.kind) {
      case "bool":
        return "reader.readBool()";
      case "int":
        return "reader.readInt()";
      case "float32":
      case "float64":
        return "reader.readNumber()";
      case "string":
        return "reader.readString()";
      case "bytes":
        return "reader.readBytes()";
      case "enum":
        return `${rt}readEnum(reader, ${lowerFirst(type.name)}Values)`;
      case "struct":
        return `read${type.name}(reader)`;
      case "optional":
        return `(${rt}takeNil(reader) ? null : ${this.#readExpression(type.value)})`;
      case "array": {
        const name = `read${helperName(type)}`;
        if (!this.#helpers.has(name)) {
          this.#helpers.set(name, "");
          this.#helpers.set(
            name,
            [
              `function ${name}(reader: MessagePackReader): ${tsType(type)} {`,
              `  const length = ${rt}readArrayLength(reader, ${type.maxItems});`,
              `  const items: ${tsType(type)} = [];`,
              "  for (let i = 0; i < length; i++) {",
              "    try {",
              `      items.push(${this.#readExpression(type.item)});`,
              "    } catch (error) {",
              `      throw ${rt}withPathSegment(error, i);`,
              "    }",
              "  }",
              "  reader.endContainer();",
              "  return items;",
              "}",
            ].join("\n"),
          );
        }
        return `${name}(reader)`;
      }
    }
  }

  #fromJsonExpression(type: ResolvedType, expr: string): string {
    const rt = this.#rt;
    switch (type.kind) {
      case "bool":
        return `${rt}jsonBool(${expr})`;
      case "int":
      case "float32":
      case "float64":
        return `${rt}jsonNumber(${expr})`;
      case "string":
        return `${rt}jsonString(${expr})`;
      case "bytes":
        return `${rt}jsonBytes(${expr})`;
      case "enum":
        return `${rt}jsonEnum(${expr}, ${lowerFirst(type.name)}Values)`;
      case "struct":
        return `fromJson${type.name}(${expr})`;
      case "optional":
        return `(${expr} === null ? null : ${this.#fromJsonExpression(type.value, expr)})`;
      case "array": {
        const name = `fromJson${helperName(type)}`;
        if (!this.#helpers.has(name)) {
          this.#helpers.set(name, "");
          this.#helpers.set(
            name,
            [
              `function ${name}(json: unknown): ${tsType(type)} {`,
              `  const items = ${rt}jsonArray(json, ${type.maxItems});`,
              `  const out: ${tsType(type)} = [];`,
              "  for (let i = 0; i < items.length; i++) {",
              "    try {",
              `      out.push(${this.#fromJsonExpression(type.item, "items[i]")});`,
              "    } catch (error) {",
              `      throw ${rt}withPathSegment(error, i);`,
              "    }",
              "  }",
              "  return out;",
              "}",
            ].join("\n"),
          );
        }
        return `${name}(${expr})`;
      }
    }
  }
}

/** The `Values` list and `Index` map of an enum (the codec reads and writes these). */
export function enumTables(name: string, values: readonly string[]): string[] {
  const lower = lowerFirst(name);
  return [
    `const ${lower}Values: readonly ${name}[] = [${
      values.map((v) => JSON.stringify(v)).join(", ")
    }];`,
    `const ${lower}Index: Readonly<Record<${name}, number>> = {`,
    ...values.map((v, i) => `  ${v}: ${i},`),
    "};",
    "",
  ];
}

/** The TS type of a field. */
export function tsType(type: ResolvedType): string {
  switch (type.kind) {
    case "bool":
      return "boolean";
    case "int":
    case "float32":
    case "float64":
      return "number";
    case "string":
      return "string";
    case "bytes":
      return "Uint8Array";
    case "array":
      return `${tsType(type.item)}[]`;
    case "optional":
      return `${tsType(type.value)} | null`;
    case "enum":
    case "struct":
      return type.name;
  }
}

/** The value of a missing field (`offset` is where the reader stands, for the struct error). */
function defaultExpression(type: ResolvedType, offset: string, rt: string): string {
  switch (type.kind) {
    case "bool":
      return "false";
    case "int":
    case "float32":
    case "float64":
      return "0";
    case "string":
      return '""';
    case "bytes":
      return "new Uint8Array(0)";
    case "array":
      return "[]";
    case "optional":
      return "null";
    case "enum":
      return `${lowerFirst(type.name)}Values[0]`;
    case "struct":
      return `${rt}requireStruct(${offset})`;
  }
}

/** The JSON value of a field: bytes become base64, structs plain objects in field order. */
function toJsonExpression(type: ResolvedType, expr: string): string {
  switch (type.kind) {
    case "bytes":
      return `encodeBase64(${expr})`;
    case "struct":
      return `toJson${type.name}(${expr})`;
    case "optional":
      return `(${expr} == null ? null : ${toJsonExpression(type.value, expr)})`;
    case "array": {
      const inner = toJsonExpression(type.item, "item");
      return inner === "item" ? `[...${expr}]` : `${expr}.map((item) => ${inner})`;
    }
    default:
      return expr;
  }
}

/** A PascalCase identifier for an array type with its limit, e.g. `ComponentBlobArray64`. */
export function helperName(type: ResolvedType & { kind: "array" }): string {
  const item = canonicalType(type.item).replace(/^(struct|enum):/, "").replace(
    /[^A-Za-z0-9]+(.)?/g,
    (_match, next: string | undefined) => (next ?? "").toUpperCase(),
  );
  const pascal = item[0].toUpperCase() + item.slice(1);
  return `${pascal}Array${type.maxItems}`;
}
