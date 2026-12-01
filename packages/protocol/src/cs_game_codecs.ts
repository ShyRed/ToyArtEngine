/**
 * The codec methods of a Game's generated C# (M10 contract §4.4): explicit `MessagePackWriter` /
 * `MessagePackReader` methods per struct and payload with the schema's limits, `Utf8JsonReader`
 * row readers for data tables, and blob readers for server-visible Components (the save-purpose
 * `encodeValue` map form of `@toyart/net`: string keys, safe integers as integers, other numbers as
 * float64, unknown keys skipped). No reflection and no `MessagePackSerializer` (Native AOT).
 *
 * Every failure throws `ProtocolMessageException`; the record methods prepend the field path as the
 * error unwinds, like the TS codec. The helpers live in `ToyArtEngine.Server.Gameplay.GamePayloadRuntime`.
 *
 * @module
 */

import { lowerFirst, pascalCase, type ResolvedField, type ResolvedType } from "./model.ts";
import { type CsRecord, csType, helperName } from "./cs_shared.ts";

const RT = "GamePayloadRuntime";

/** Writes the methods of the codec class; collects the array helpers they use. */
export class CsGameCodecs {
  readonly #helpers = new Map<string, string[]>();
  readonly #enumCounts: ReadonlyMap<string, number>;

  /** `enumCounts`: the member count of every enum the records use. */
  constructor(enumCounts: ReadonlyMap<string, number>) {
    this.#enumCounts = enumCounts;
  }

  /** The array helpers used so far. */
  helpers(): string[] {
    return [...this.#helpers.values()].flatMap((lines) => ["", ...lines]);
  }

  // ---- MessagePack -------------------------------------------------------------------------------

  /** `Read<Name>` and `Write<Name>`. */
  binary(record: CsRecord): string[] {
    return ["", ...this.#reader(record), "", ...this.#writer(record)];
  }

  #reader(record: CsRecord): string[] {
    const lines = [
      `    /// <summary>Reads one <see cref="${record.name}"/>; fewer fields take defaults, more are skipped.</summary>`,
      `    public static ${record.name} Read${record.name}(ref MessagePackReader reader)`,
      "    {",
      `        var count = ${RT}.ReadFieldCount(ref reader);`,
      '        var at = "";',
      "        try",
      "        {",
    ];
    record.fields.forEach((field, index) => {
      lines.push(
        `            at = "${field.name}";`,
        `            var v${index} = count > ${index} ? ${this.#readExpression(field.type)} : ${
          defaultExpression(field.type)
        };`,
      );
    });
    lines.push(
      '            at = "";',
      `            for (var extra = ${record.fields.length}; extra < count; extra++)`,
      "            {",
      "                reader.Skip();",
      "            }",
      "",
      `            return new ${record.name}`,
      "            {",
      ...record.fields.map((f, i) => `                ${pascalCase(f.name)} = v${i},`),
      "            };",
      "        }",
      "        catch (ProtocolMessageException exception)",
      "        {",
      `            throw ${RT}.Within(exception, at);`,
      "        }",
      "    }",
    );
    return lines;
  }

  #writer(record: CsRecord): string[] {
    const lines = [
      `    /// <summary>Writes <paramref name="value"/> after checking the schema's limits.</summary>`,
      `    public static void Write${record.name}(ref MessagePackWriter writer, ${record.name} value)`,
      "    {",
      `        ${RT}.RequireStruct(value);`,
      `        writer.WriteArrayHeader(${record.fields.length});`,
      '        var at = "";',
      "        try",
      "        {",
    ];
    for (const field of record.fields) {
      lines.push(`            at = "${field.name}";`);
      lines.push(
        ...this.#writeStatements(field.type, `value.${pascalCase(field.name)}`, 0).map((l) =>
          `            ${l}`
        ),
      );
    }
    lines.push(
      "        }",
      "        catch (ProtocolMessageException exception)",
      "        {",
      `            throw ${RT}.Within(exception, at);`,
      "        }",
      "    }",
    );
    return lines;
  }

  #readExpression(type: ResolvedType): string {
    switch (type.kind) {
      case "bool":
        return `${RT}.ReadBool(ref reader)`;
      case "int":
        return `${RT}.Read${intMethod(type.width)}(ref reader, ${type.min}L, ${type.max}L)`;
      case "float32":
        return `${RT}.ReadFloat32(ref reader)`;
      case "float64":
        return `${RT}.ReadFloat64(ref reader)`;
      case "string":
        return `${RT}.ReadString(ref reader, ${type.maxLength})`;
      case "bytes":
        return `${RT}.ReadBytes(ref reader, ${type.maxBytes})`;
      case "enum":
        return `(${type.name})${RT}.ReadEnum(ref reader, ${this.#enumCount(type.name)})`;
      case "struct":
        return `Read${type.name}(ref reader)`;
      case "optional":
        return `(${RT}.TryReadNil(ref reader) ? (${csType(type.value)}?)null : ${
          this.#readExpression(type.value)
        })`;
      case "array": {
        const name = `Read${helperName(type)}`;
        if (!this.#helpers.has(name)) {
          this.#helpers.set(name, []);
          const itemType = csType(type.item);
          this.#helpers.set(name, [
            `    private static ${csType(type)} ${name}(ref MessagePackReader reader)`,
            "    {",
            `        var length = ${RT}.ReadArrayLength(ref reader, ${type.maxItems});`,
            `        var items = ${allocate(itemType, "length")};`,
            "        for (var i = 0; i < length; i++)",
            "        {",
            "            try",
            "            {",
            `                items[i] = ${this.#readExpression(type.item)};`,
            "            }",
            "            catch (ProtocolMessageException exception)",
            "            {",
            `                throw ${RT}.Within(exception, i);`,
            "            }",
            "        }",
            "",
            "        return items;",
            "    }",
          ]);
        }
        return `${name}(ref reader)`;
      }
    }
  }

  #writeStatements(type: ResolvedType, expr: string, depth: number): string[] {
    switch (type.kind) {
      case "bool":
      case "float32":
      case "float64":
        return [`writer.Write(${expr});`];
      case "int":
        return [`${RT}.CheckInt(${expr}, ${type.min}L, ${type.max}L);`, `writer.Write(${expr});`];
      case "string":
        return [`${RT}.CheckString(${expr}, ${type.maxLength});`, `writer.Write(${expr});`];
      case "bytes":
        return [`${RT}.CheckBytes(${expr}, ${type.maxBytes});`, `writer.Write(${expr});`];
      case "enum":
        return [
          `${RT}.CheckEnum((int)${expr}, ${this.#enumCount(type.name)});`,
          `writer.Write((int)${expr});`,
        ];
      case "struct":
        return [`Write${type.name}(ref writer, ${expr});`];
      case "optional": {
        const name = `o${depth}`;
        return [
          `if (${expr} is { } ${name})`,
          "{",
          ...this.#writeStatements(type.value, name, depth + 1).map((l) => `    ${l}`),
          "}",
          "else",
          "{",
          "    writer.WriteNil();",
          "}",
        ];
      }
      case "array": {
        const items = `items${depth}`;
        const i = `i${depth}`;
        return [
          "{",
          `    var ${items} = ${expr};`,
          `    ${RT}.CheckArray(${items}, ${type.maxItems});`,
          `    writer.WriteArrayHeader(${items}.Length);`,
          `    for (var ${i} = 0; ${i} < ${items}.Length; ${i}++)`,
          "    {",
          "        try",
          "        {",
          ...this.#writeStatements(type.item, `${items}[${i}]`, depth + 1).map((l) =>
            `            ${l}`
          ),
          "        }",
          "        catch (ProtocolMessageException exception)",
          "        {",
          `            throw ${RT}.Within(exception, ${i});`,
          "        }",
          "    }",
          "}",
        ];
      }
    }
  }

  #enumCount(name: string): number {
    const count = this.#enumCounts.get(name);
    if (count === undefined) throw new Error(`Unknown enum ${name}.`);
    return count;
  }

  // ---- JSON rows (data tables) ---------------------------------------------------------------

  /** `Read<Name>Json`: one JSON object; unknown properties are skipped, missing ones take defaults. */
  json(record: CsRecord): string[] {
    const lines = [
      "",
      `    /// <summary>Reads one <see cref="${record.name}"/> from the JSON object at the reader's current token.</summary>`,
      `    public static ${record.name} Read${record.name}Json(ref Utf8JsonReader reader)`,
      "    {",
      `        ${RT}.JsonStartObject(ref reader);`,
    ];
    record.fields.forEach((field, index) => {
      const type = field.type.kind === "struct" ? `${csType(field.type)}?` : csType(field.type);
      const initial = field.type.kind === "struct" ? "null" : defaultExpression(field.type);
      lines.push(`        ${type} v${index} = ${initial};`);
    });
    lines.push(
      '        var at = "";',
      "        try",
      "        {",
      `            while (${RT}.JsonNextProperty(ref reader, out var name))`,
      "            {",
      "                at = name;",
      "                switch (name)",
      "                {",
    );
    record.fields.forEach((field, index) => {
      lines.push(
        `                    case "${field.name}":`,
        `                        v${index} = ${this.#jsonExpression(field.type)};`,
        "                        break;",
      );
    });
    lines.push(
      "                    default:",
      "                        reader.Skip();",
      "                        break;",
      "                }",
      "            }",
      "",
    );
    record.fields.forEach((field, index) => {
      if (field.type.kind !== "struct") return;
      lines.push(
        `            at = "${field.name}";`,
        `            var r${index} = v${index} ?? throw ${RT}.MissingStruct();`,
      );
    });
    lines.push(
      '            at = "";',
      `            return new ${record.name}`,
      "            {",
      ...record.fields.map((f, i) =>
        `                ${pascalCase(f.name)} = ${f.type.kind === "struct" ? "r" : "v"}${i},`
      ),
      "            };",
      "        }",
      "        catch (ProtocolMessageException exception)",
      "        {",
      `            throw ${RT}.Within(exception, at);`,
      "        }",
      "    }",
    );
    return lines;
  }

  #jsonExpression(type: ResolvedType): string {
    switch (type.kind) {
      case "bool":
        return `${RT}.JsonBool(ref reader)`;
      case "int":
        return `${RT}.Json${intMethod(type.width)}(ref reader, ${type.min}L, ${type.max}L)`;
      case "float32":
        return `(float)${RT}.JsonFloat64(ref reader)`;
      case "float64":
        return `${RT}.JsonFloat64(ref reader)`;
      case "string":
        return `${RT}.JsonString(ref reader, ${type.maxLength})`;
      case "bytes":
        return `${RT}.JsonBytes(ref reader, ${type.maxBytes})`;
      case "enum":
        return `(${type.name})${RT}.JsonEnum(ref reader, ${lowerFirst(type.name)}Names)`;
      case "struct":
        return `Read${type.name}Json(ref reader)`;
      case "optional":
        return `(${RT}.JsonIsNull(ref reader) ? (${csType(type.value)}?)null : ${
          this.#jsonExpression(type.value)
        })`;
      case "array": {
        const name = `Read${helperName(type)}Json`;
        if (!this.#helpers.has(name)) {
          this.#helpers.set(name, []);
          this.#helpers.set(name, [
            `    private static ${csType(type)} ${name}(ref Utf8JsonReader reader)`,
            "    {",
            `        ${RT}.JsonStartArray(ref reader);`,
            `        var items = new List<${csType(type.item)}>();`,
            `        while (${RT}.JsonNextItem(ref reader, ${type.maxItems}, items.Count))`,
            "        {",
            "            try",
            "            {",
            `                items.Add(${this.#jsonExpression(type.item)});`,
            "            }",
            "            catch (ProtocolMessageException exception)",
            "            {",
            `                throw ${RT}.Within(exception, items.Count);`,
            "            }",
            "        }",
            "",
            "        return [.. items];",
            "    }",
          ]);
        }
        return `${name}(ref reader)`;
      }
    }
  }

  // ---- Blobs (server-visible Components) -----------------------------------------------------

  /** `Read<Type>Blob`: the save-purpose `encodeValue` map; unknown keys are skipped. */
  blob(typeName: string, fields: readonly ResolvedField[]): string[] {
    const lines = [
      "",
      `    /// <summary>Reads <see cref="${typeName}"/> from a Component blob (a map by field name).</summary>`,
      `    public static ${typeName} Read${typeName}Blob(ref MessagePackReader reader)`,
      "    {",
      `        var count = ${RT}.ReadMapCount(ref reader);`,
    ];
    fields.forEach((field, index) => {
      lines.push(`        var v${index} = ${defaultExpression(field.type)};`);
    });
    lines.push(
      '        var at = "";',
      "        try",
      "        {",
      "            for (var entry = 0; entry < count; entry++)",
      "            {",
      `                var key = ${RT}.ReadMapKey(ref reader);`,
      "                at = key;",
      "                switch (key)",
      "                {",
    );
    fields.forEach((field, index) => {
      lines.push(
        `                    case "${field.name}":`,
        `                        v${index} = ${blobExpression(field.type)};`,
        "                        break;",
      );
    });
    lines.push(
      "                    default:",
      "                        reader.Skip();",
      "                        break;",
      "                }",
      "            }",
      "",
      `            return new ${typeName}`,
      "            {",
      ...fields.map((f, i) => `                ${pascalCase(f.name)} = v${i},`),
      "            };",
      "        }",
      "        catch (ProtocolMessageException exception)",
      "        {",
      `            throw ${RT}.Within(exception, at);`,
      "        }",
      "    }",
    );
    return lines;
  }
}

/** A blob value: integers may arrive as integral floats, floats as integers; optionals as nil. */
function blobExpression(type: ResolvedType): string {
  switch (type.kind) {
    case "bool":
      return `${RT}.ReadBool(ref reader)`;
    case "int":
      return `${RT}.ReadBlob${intMethod(type.width)}(ref reader, ${type.min}L, ${type.max}L)`;
    case "float32":
      return `${RT}.ReadFloat32(ref reader)`;
    case "float64":
      return `${RT}.ReadFloat64(ref reader)`;
    case "string":
      return `${RT}.ReadString(ref reader, ${type.maxLength})`;
    case "optional":
      return `(${RT}.TryReadNil(ref reader) ? (${csType(type.value)}?)null : ${
        blobExpression(type.value)
      })`;
    default:
      throw new Error(`A blob field cannot be ${type.kind}.`);
  }
}

/** `Int32`, `UInt32` or `Int64`: the runtime method suffix of an integer width. */
function intMethod(width: "int32" | "uint32" | "int64"): string {
  return width === "int32" ? "Int32" : width === "uint32" ? "UInt32" : "Int64";
}

/** `new T[length]` with the brackets of nested arrays in the right place. */
function allocate(itemType: string, length: string): string {
  const bracket = itemType.indexOf("[");
  return bracket < 0
    ? `new ${itemType}[${length}]`
    : `new ${itemType.slice(0, bracket)}[${length}]${itemType.slice(bracket)}`;
}

/** The C# value of a missing field. */
export function defaultExpression(type: ResolvedType): string {
  switch (type.kind) {
    case "bool":
      return "false";
    case "int":
      return type.width === "int32" ? "0" : type.width === "uint32" ? "0u" : "0L";
    case "float32":
      return "0f";
    case "float64":
      return "0d";
    case "string":
      return '""';
    case "bytes":
      return "Array.Empty<byte>()";
    case "array":
      return `Array.Empty<${csType(type.item)}>()`;
    case "optional":
      return `(${csType(type.value)}?)null`;
    case "enum":
      return `(${type.name})0`;
    case "struct":
      return `throw ${RT}.MissingStruct()`;
  }
}
