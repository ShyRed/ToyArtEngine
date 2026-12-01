/**
 * Writes the C# `ProtocolJson` class: the JSON debug form (NET-04) on `Utf8JsonWriter` and
 * `JsonDocument`, without reflection (AOT safe).
 *
 * @module
 */

import {
  pascalCase,
  type ProtocolModel,
  type ResolvedType,
} from "../../packages/protocol/src/model.ts";
import {
  arrayAllocation,
  type CsRecord,
  csType,
  helperName,
} from "../../packages/protocol/src/cs_shared.ts";

/** Writes `ProtocolJson`. */
export class CsJsonGenerator {
  readonly #model: ProtocolModel;
  readonly #jsonHelpers = new Map<string, string[]>();
  #uid = 0;

  constructor(model: ProtocolModel) {
    this.#model = model;
  }

  // ---- JSON ----------------------------------------------------------------------------------

  generate(): string[] {
    const model = this.#model;
    const records: CsRecord[] = [...model.structs, ...model.messages];
    const lines = [
      '/// <summary>The JSON debug form <c>{"type":"Snapshot","data":{…}}</c> (NET-04): named fields, enum names, base64 bytes.</summary>',
      "public static class ProtocolJson",
      "{",
      '    /// <summary>Validates <paramref name="message"/> and writes its JSON form.</summary>',
      "    public static void Write(Utf8JsonWriter writer, IProtocolMessage message)",
      "    {",
      "        ArgumentNullException.ThrowIfNull(writer);",
      "        ArgumentNullException.ThrowIfNull(message);",
      "        ProtocolValidation.ThrowIfInvalid(message);",
      "        writer.WriteStartObject();",
      "        switch (message)",
      "        {",
      ...model.messages.flatMap((m) => [
        `            case ${m.name} value:`,
        `                writer.WriteString("type", "${m.name}");`,
        '                writer.WritePropertyName("data");',
        `                Write${m.name}(writer, value);`,
        "                break;",
      ]),
      "        }",
      "",
      "        writer.WriteEndObject();",
      "    }",
      "",
      "    /// <summary>The JSON form as a string.</summary>",
      "    public static string Write(IProtocolMessage message)",
      "    {",
      "        var buffer = new ArrayBufferWriter<byte>(256);",
      "        using (var writer = new Utf8JsonWriter(buffer))",
      "        {",
      "            Write(writer, message);",
      "        }",
      "",
      "        return Encoding.UTF8.GetString(buffer.WrittenSpan);",
      "    }",
      "",
      '    /// <summary>Decodes and validates the JSON form; throws <see cref="ProtocolMessageException"/> on any problem.</summary>',
      "    public static IProtocolMessage Read(string text, ProtocolLimits limits)",
      "    {",
      "        ArgumentNullException.ThrowIfNull(text);",
      "        ArgumentNullException.ThrowIfNull(limits);",
      "        int byteCount = Encoding.UTF8.GetByteCount(text);",
      "        if (byteCount > limits.MaxBytes)",
      "        {",
      '            throw new ProtocolMessageException("", byteCount + " bytes exceed the limit of " + limits.MaxBytes);',
      "        }",
      "",
      "        JsonDocument document;",
      "        try",
      "        {",
      "            document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = limits.MaxDepth });",
      "        }",
      "        catch (JsonException exception)",
      "        {",
      '            throw new ProtocolMessageException("", "not valid JSON or too deep: " + exception.Message, exception);',
      "        }",
      "",
      "        using (document)",
      "        {",
      "            var root = document.RootElement;",
      "            if (root.ValueKind != JsonValueKind.Object)",
      "            {",
      '                throw new ProtocolMessageException("", "expected a JSON object");',
      "            }",
      "",
      '            string type = root.TryGetProperty("type", out var typeElement) && typeElement.ValueKind == JsonValueKind.String',
      "                ? typeElement.GetString()!",
      '                : "";',
      '            var data = root.TryGetProperty("data", out var dataElement) ? dataElement : default;',
      "            IProtocolMessage message = type switch",
      "            {",
      ...model.messages.map((m) =>
        `                "${m.name}" => Read${m.name}(data, "${m.name}"),`
      ),
      '                _ => throw new ProtocolMessageException("type", "unknown message type \\"" + type + "\\""),',
      "            };",
      "            ProtocolValidation.ThrowIfInvalid(message);",
      "            return message;",
      "        }",
      "    }",
    ];

    for (const def of model.enums) {
      lines.push(
        "",
        `    private static string NameOf(${def.name} value) => value switch`,
        "    {",
        ...def.values.map((v) => `        ${def.name}.${pascalCase(v)} => "${v}",`),
        "        _ => ((int)value).ToString(System.Globalization.CultureInfo.InvariantCulture),",
        "    };",
        "",
        `    private static ${def.name} Read${def.name}(JsonElement element, string path)`,
        "    {",
        "        string? name = element.ValueKind == JsonValueKind.String ? element.GetString() : null;",
        "        return name switch",
        "        {",
        ...def.values.map((v) => `            "${v}" => ${def.name}.${pascalCase(v)},`),
        `            _ => throw new ProtocolMessageException(path, "expected a ${def.name} name"),`,
        "        };",
        "    }",
      );
    }

    for (const record of records) {
      lines.push(
        "",
        `    private static void Write${record.name}(Utf8JsonWriter writer, ${record.name} value)`,
        "    {",
        "        writer.WriteStartObject();",
      );
      for (const field of record.fields) {
        lines.push(
          `        writer.WritePropertyName("${field.name}");`,
          ...this.#jsonWrite(field.type, `value.${pascalCase(field.name)}`, 0).map((l) =>
            `        ${l}`
          ),
        );
      }
      lines.push("        writer.WriteEndObject();", "    }");

      lines.push(
        "",
        `    private static ${record.name} Read${record.name}(JsonElement element, string path)`,
        "    {",
        "        if (element.ValueKind == JsonValueKind.Undefined)",
        "        {",
        `            return new ${record.name}();`,
        "        }",
        "",
        "        if (element.ValueKind != JsonValueKind.Object)",
        "        {",
        '            throw new ProtocolMessageException(path, "expected an object");',
        "        }",
        "",
        `        var value = new ${record.name}();`,
      );
      for (const field of record.fields) {
        lines.push(
          `        if (element.TryGetProperty("${field.name}", out var ${field.name}Element))`,
          "        {",
          `            value.${pascalCase(field.name)} = ${
            this.#jsonRead(field.type, `${field.name}Element`, `path + ".${field.name}"`)
          };`,
          "        }",
          "",
        );
      }
      lines.push("        return value;", "    }");
    }

    for (const helper of this.#jsonHelpers.values()) lines.push("", ...helper);

    lines.push(
      "",
      "    private static bool ReadBool(JsonElement element, string path) => element.ValueKind switch",
      "    {",
      "        JsonValueKind.True => true,",
      "        JsonValueKind.False => false,",
      '        _ => throw new ProtocolMessageException(path, "expected a boolean"),',
      "    };",
      "",
      "    private static int ReadInt32(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.Number && element.TryGetInt32(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected an int32");',
      "",
      "    private static uint ReadUInt32(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.Number && element.TryGetUInt32(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected a uint32");',
      "",
      "    private static long ReadInt64(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.Number && element.TryGetInt64(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected an int64");',
      "",
      "    private static float ReadFloat32(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.Number && element.TryGetSingle(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected a float32");',
      "",
      "    private static double ReadFloat64(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.Number && element.TryGetDouble(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected a float64");',
      "",
      "    private static string ReadString(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.String",
      "            ? element.GetString()!",
      '            : throw new ProtocolMessageException(path, "expected a string");',
      "",
      "    private static byte[] ReadBytes(JsonElement element, string path) =>",
      "        element.ValueKind == JsonValueKind.String && element.TryGetBytesFromBase64(out var value)",
      "            ? value",
      '            : throw new ProtocolMessageException(path, "expected base64 text");',
      "}",
    );
    return lines;
  }

  #jsonWrite(type: ResolvedType, expr: string, depth: number): string[] {
    switch (type.kind) {
      case "bool":
        return [`writer.WriteBooleanValue(${expr});`];
      case "int":
      case "float32":
      case "float64":
        return [`writer.WriteNumberValue(${expr});`];
      case "string":
        return [`writer.WriteStringValue(${expr});`];
      case "bytes":
        return [`writer.WriteBase64StringValue(${expr});`];
      case "enum":
        return [`writer.WriteStringValue(NameOf(${expr}));`];
      case "struct":
        return [`Write${type.name}(writer, ${expr});`];
      case "optional": {
        const name = `present${this.#uid++}`;
        return [
          `if (${expr} is { } ${name})`,
          "{",
          ...this.#jsonWrite(type.value, name, depth + 1).map((l) => `    ${l}`),
          "}",
          "else",
          "{",
          "    writer.WriteNullValue();",
          "}",
          "",
        ];
      }
      case "array": {
        const item = `item${depth}`;
        return [
          "writer.WriteStartArray();",
          `foreach (var ${item} in ${expr})`,
          "{",
          ...this.#jsonWrite(type.item, item, depth + 1).map((l) => `    ${l}`),
          "}",
          "",
          "writer.WriteEndArray();",
        ];
      }
    }
  }

  #jsonRead(type: ResolvedType, element: string, path: string): string {
    switch (type.kind) {
      case "bool":
        return `ReadBool(${element}, ${path})`;
      case "int":
        return `${
          type.width === "int32"
            ? "ReadInt32"
            : type.width === "uint32"
            ? "ReadUInt32"
            : "ReadInt64"
        }(${element}, ${path})`;
      case "float32":
        return `ReadFloat32(${element}, ${path})`;
      case "float64":
        return `ReadFloat64(${element}, ${path})`;
      case "string":
        return `ReadString(${element}, ${path})`;
      case "bytes":
        return `ReadBytes(${element}, ${path})`;
      case "enum":
      case "struct":
        return `Read${type.name}(${element}, ${path})`;
      case "optional":
        return `${element}.ValueKind == JsonValueKind.Null ? null : ${
          this.#jsonRead(type.value, element, path)
        }`;
      case "array": {
        const name = `Read${helperName(type)}`;
        if (!this.#jsonHelpers.has(name)) {
          this.#jsonHelpers.set(name, []);
          const itemType = csType(type.item);
          this.#jsonHelpers.set(name, [
            `    private static ${itemType}[] ${name}(JsonElement element, string path)`,
            "    {",
            "        if (element.ValueKind != JsonValueKind.Array)",
            "        {",
            '            throw new ProtocolMessageException(path, "expected an array");',
            "        }",
            "",
            "        int length = element.GetArrayLength();",
            `        if (length > ${type.maxItems})`,
            "        {",
            `            throw new ProtocolMessageException(path, length + " items exceed the limit of ${type.maxItems}");`,
            "        }",
            "",
            `        var items = new ${arrayAllocation(type.item)};`,
            "        int index = 0;",
            "        foreach (var item in element.EnumerateArray())",
            "        {",
            `            items[index] = ${
              this.#jsonRead(type.item, "item", 'path + "[" + index + "]"')
            };`,
            "            index++;",
            "        }",
            "",
            "        return items;",
            "    }",
          ]);
        }
        return `${name}(${element}, ${path})`;
      }
    }
  }
}
