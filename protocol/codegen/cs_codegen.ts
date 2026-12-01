/**
 * Writes `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` (M09 contract §3.1, §4.3):
 * enums, `[MessagePackObject]` classes, `IProtocolMessage`, `ProtocolCodec` (the envelope with the
 * byte and depth limits), `ProtocolJson` (Utf8JsonWriter / JsonDocument, no reflection),
 * `ProtocolValidation`, `ProtocolInfo` and `ProtocolLimits`.
 *
 * Every type is AOT safe: MessagePack-CSharp's source generator writes the formatters into the
 * generated `ProtocolResolver`, and the codec never falls back to the dynamic resolvers.
 *
 * @module
 */

import { GENERATED_NOTICE } from "./ts_codegen.ts";
import { pascalCase, type ProtocolModel } from "../../packages/protocol/src/model.ts";
import {
  type CsRecord,
  csType,
  initializer,
  xmlEscape,
} from "../../packages/protocol/src/cs_shared.ts";
import { CsValidationGenerator } from "./cs_validation_codegen.ts";
import { CsJsonGenerator } from "./cs_json_codegen.ts";

/** Generates the C# file for `model`. */
export function generateCSharp(model: ProtocolModel, hash: string): string {
  return new CsGenerator(model, hash).generate();
}

class CsGenerator {
  readonly #model: ProtocolModel;
  readonly #hash: string;

  constructor(model: ProtocolModel, hash: string) {
    this.#model = model;
    this.#hash = hash;
  }

  generate(): string {
    const model = this.#model;
    const out: string[] = [];
    out.push(...GENERATED_NOTICE.map((line) => `// ${line}`));
    out.push(
      "#nullable enable",
      "",
      "using System;",
      "using System.Buffers;",
      "using System.Text;",
      "using System.Text.Json;",
      "using MessagePack;",
      "using MessagePack.Resolvers;",
      "",
      "namespace ToyArtEngine.Protocol;",
      "",
      "/// <summary>Stable numeric message ids, written in the message envelope.</summary>",
      "public static class MessageIds",
      "{",
      ...model.messages.map((m) => `    public const int ${m.name} = ${m.id};`),
      "}",
      "",
      "/// <summary>Who sends a message.</summary>",
      "public enum ProtocolDirection",
      "{",
      "    /// <summary>Sent by clients.</summary>",
      "    ToServer = 0,",
      "    /// <summary>Sent by the server.</summary>",
      "    ToClient = 1,",
      "}",
      "",
      "/// <summary>Every protocol message class implements this.</summary>",
      "public interface IProtocolMessage",
      "{",
      '    /// <summary>The message\'s stable id (<see cref="MessageIds"/>).</summary>',
      "    int MessageId { get; }",
      "}",
      "",
      ...this.#info(),
      ...this.#limits(),
      ...this.#exception(),
    );

    for (const def of model.enums) {
      out.push("", `/// <summary>${xmlEscape(def.doc)}</summary>`, `public enum ${def.name}`, "{");
      def.values.forEach((value, index) => out.push(`    ${pascalCase(value)} = ${index},`));
      out.push("}");
    }

    for (const record of model.structs) out.push("", ...this.#class(record, null));
    for (const message of model.messages) out.push("", ...this.#class(message, message.id));

    out.push(
      "",
      "/// <summary>The source-generated MessagePack resolver of the protocol types (AOT safe).</summary>",
      "[GeneratedMessagePackResolver]",
      "internal partial class ProtocolResolver",
      "{",
      "}",
      "",
      ...this.#codec(),
      "",
      ...new CsValidationGenerator(model).generate(),
      "",
      ...new CsJsonGenerator(model).generate(),
    );
    return out.join("\n") + "\n";
  }

  #info(): string[] {
    const model = this.#model;
    return [
      "/// <summary>Version, schema hash and message directions from protocol/schema.ts.</summary>",
      "public static class ProtocolInfo",
      "{",
      "    /// <summary>The protocol version the handshake compares.</summary>",
      `    public const int Version = ${model.version};`,
      "",
      "    /// <summary>First 16 hex chars of SHA-256 over the canonical schema description (diagnostics only).</summary>",
      `    public const string SchemaHash = "${this.#hash}";`,
      "",
      '    /// <summary>The direction of message <paramref name="id"/>; throws for an unknown id.</summary>',
      "    public static ProtocolDirection DirectionOf(int id) => id switch",
      "    {",
      ...model.messages.map((m) =>
        `        ${m.id} => ProtocolDirection.${
          m.direction === "toServer" ? "ToServer" : "ToClient"
        },`
      ),
      '        _ => throw new ArgumentOutOfRangeException(nameof(id), id, "Unknown message id."),',
      "    };",
      "",
      '    /// <summary>The name of message <paramref name="id"/>, or null for an unknown id.</summary>',
      "    public static string? NameOf(int id) => id switch",
      "    {",
      ...model.messages.map((m) => `        ${m.id} => "${m.name}",`),
      "        _ => null,",
      "    };",
      "}",
      "",
    ];
  }

  #limits(): string[] {
    return [
      "/// <summary>Decode limits: the whole message's bytes and the nesting depth (envelope included).</summary>",
      "public sealed class ProtocolLimits",
      "{",
      "    private MessagePackSerializerOptions? _options;",
      "",
      "    /// <summary>Creates limits; both must be positive.</summary>",
      "    public ProtocolLimits(int maxBytes, int maxDepth)",
      "    {",
      "        ArgumentOutOfRangeException.ThrowIfLessThan(maxBytes, 1);",
      "        ArgumentOutOfRangeException.ThrowIfLessThan(maxDepth, 2);",
      "        ArgumentOutOfRangeException.ThrowIfGreaterThan(maxDepth, 256);",
      "        MaxBytes = maxBytes;",
      "        MaxDepth = maxDepth;",
      "    }",
      "",
      "    /// <summary>The server defaults: 65 536 bytes, depth 12 (<c>ToyArt:Realtime</c>).</summary>",
      "    public static ProtocolLimits ServerDefault { get; } = new(65536, 12);",
      "",
      "    /// <summary>The largest whole message in bytes.</summary>",
      "    public int MaxBytes { get; }",
      "",
      "    /// <summary>The deepest nesting of arrays and maps, the envelope included.</summary>",
      "    public int MaxDepth { get; }",
      "",
      "    internal MessagePackSerializerOptions SerializerOptions => _options ??= ProtocolCodec.Options",
      "        .WithSecurity(MessagePackSecurity.UntrustedData.WithMaximumObjectGraphDepth(MaxDepth));",
      "}",
      "",
    ];
  }

  #exception(): string[] {
    return [
      '/// <summary>A message that is malformed or breaks a schema limit; <see cref="Path"/> names the field.</summary>',
      "public sealed class ProtocolMessageException : Exception",
      "{",
      '    /// <summary>Creates the exception for <paramref name="path"/> (empty for the whole message).</summary>',
      "    public ProtocolMessageException(string path, string rule, Exception? inner = null)",
      '        : base(path.Length == 0 ? rule : path + ": " + rule, inner)',
      "    {",
      "        Path = path;",
      "        Rule = rule;",
      "    }",
      "",
      "    /// <summary>The field path, e.g. <c>Snapshot.spawns[0].transform.x</c>; empty for the whole message.</summary>",
      "    public string Path { get; }",
      "",
      "    /// <summary>The broken rule.</summary>",
      "    public string Rule { get; }",
      "}",
    ];
  }

  #class(record: CsRecord, id: number | null): string[] {
    const lines = [
      `/// <summary>${xmlEscape(record.doc)}</summary>`,
      "[MessagePackObject]",
      `public sealed partial class ${record.name}${id === null ? "" : " : IProtocolMessage"}`,
      "{",
    ];
    if (id !== null) {
      lines.push(
        "    /// <inheritdoc/>",
        "    [IgnoreMember]",
        `    public int MessageId => MessageIds.${record.name};`,
        "",
      );
    }
    record.fields.forEach((field, index) => {
      if (index > 0) lines.push("");
      lines.push(
        `    [Key(${index})]`,
        `    public ${csType(field.type)} ${pascalCase(field.name)} { get; set; }${
          initializer(field.type)
        }`,
      );
    });
    lines.push("}");
    return lines;
  }

  // ---- Codec ---------------------------------------------------------------------------------

  #codec(): string[] {
    const model = this.#model;
    return [
      "/// <summary>The binary envelope <c>[id, [fields…]]</c> with the decode limits (SEC-03).</summary>",
      "public static class ProtocolCodec",
      "{",
      "    /// <summary>",
      "    /// The serializer options: the source-generated resolver plus the built-in primitives, no dynamic resolver.",
      "    /// Built without <c>MessagePackSerializerOptions.Standard</c>, whose standard resolver would root the",
      "    /// reflection-based resolvers in a Native AOT build.",
      "    /// </summary>",
      "    public static MessagePackSerializerOptions Options { get; } = new MessagePackSerializerOptions(",
      "            CompositeResolver.Create(ProtocolResolver.Instance, BuiltinResolver.Instance))",
      "        .WithSecurity(MessagePackSecurity.UntrustedData);",
      "",
      "    /// <summary>",
      '    /// Writes <paramref name="value"/> with its generated formatter. The codec calls formatters directly, not',
      "    /// <c>MessagePackSerializer</c>, whose default options reach the reflection-based resolvers (Native AOT).",
      "    /// </summary>",
      "    private static void Write<T>(ref MessagePackWriter writer, T value) =>",
      "        Options.Resolver.GetFormatterWithVerify<T>().Serialize(ref writer, value, Options);",
      "",
      '    /// <summary>Reads one <typeparamref name="T"/> with its generated formatter (see <see cref="Write"/>).</summary>',
      "    private static T Read<T>(ref MessagePackReader reader, MessagePackSerializerOptions options) =>",
      "        options.Resolver.GetFormatterWithVerify<T>().Deserialize(ref reader, options);",
      "",
      '    /// <summary>Validates <paramref name="message"/> and writes its envelope to <paramref name="output"/>.</summary>',
      "    public static void Encode(IProtocolMessage message, IBufferWriter<byte> output)",
      "    {",
      "        ArgumentNullException.ThrowIfNull(message);",
      "        ProtocolValidation.ThrowIfInvalid(message);",
      "        var writer = new MessagePackWriter(output);",
      "        writer.WriteArrayHeader(2);",
      "        writer.Write(message.MessageId);",
      "        switch (message)",
      "        {",
      ...model.messages.flatMap((m) => [
        `            case ${m.name} value:`,
        "                Write(ref writer, value);",
        "                break;",
      ]),
      "            default:",
      '                throw new ArgumentException("Unknown protocol message type " + message.GetType().Name + ".", nameof(message));',
      "        }",
      "",
      "        writer.Flush();",
      "    }",
      "",
      '    /// <summary>Validates <paramref name="message"/> and returns its envelope bytes.</summary>',
      "    public static byte[] Encode(IProtocolMessage message)",
      "    {",
      "        var buffer = new ArrayBufferWriter<byte>(256);",
      "        Encode(message, buffer);",
      "        return buffer.WrittenSpan.ToArray();",
      "    }",
      "",
      "    /// <summary>",
      '    /// Decodes and validates one message. Throws <see cref="ProtocolMessageException"/> when it is larger than',
      '    /// <see cref="ProtocolLimits.MaxBytes"/>, nests deeper than <see cref="ProtocolLimits.MaxDepth"/>, is not',
      "    /// a <c>[id, [fields…]]</c> envelope of a known id, or breaks a schema limit.",
      "    /// </summary>",
      "    public static IProtocolMessage Decode(ReadOnlyMemory<byte> bytes, ProtocolLimits limits)",
      "    {",
      "        ArgumentNullException.ThrowIfNull(limits);",
      "        if (bytes.Length > limits.MaxBytes)",
      "        {",
      '            throw new ProtocolMessageException("", bytes.Length + " bytes exceed the limit of " + limits.MaxBytes);',
      "        }",
      "",
      '        string name = "";',
      "        IProtocolMessage? message;",
      "        try",
      "        {",
      "            CheckStructure(bytes, limits.MaxDepth);",
      "            var reader = new MessagePackReader(bytes);",
      "            if (reader.NextMessagePackType != MessagePackType.Array || reader.ReadArrayHeader() != 2)",
      "            {",
      '                throw new ProtocolMessageException("", "expected a [messageId, fields] envelope");',
      "            }",
      "",
      "            if (reader.NextMessagePackType != MessagePackType.Integer)",
      "            {",
      '                throw new ProtocolMessageException("", "expected an integer message id");',
      "            }",
      "",
      "            int id = reader.ReadInt32();",
      '            name = ProtocolInfo.NameOf(id) ?? throw new ProtocolMessageException("", "unknown message id " + id);',
      "            if (reader.NextMessagePackType != MessagePackType.Array)",
      "            {",
      '                throw new ProtocolMessageException(name, "expected a field array");',
      "            }",
      "",
      "            reader.Depth = 1;",
      "            var options = limits.SerializerOptions;",
      "            message = id switch",
      "            {",
      ...model.messages.map((m) =>
        `                ${m.id} => Read<${m.name}>(ref reader, options),`
      ),
      "                _ => null,",
      "            };",
      "        }",
      "        catch (ProtocolMessageException)",
      "        {",
      "            throw;",
      "        }",
      "        catch (Exception exception)",
      "        {",
      '            throw new ProtocolMessageException(name, "malformed MessagePack: " + exception.Message, exception);',
      "        }",
      "",
      "        if (message is null)",
      "        {",
      '            throw new ProtocolMessageException(name, "expected a field array");',
      "        }",
      "",
      "        ProtocolValidation.ThrowIfInvalid(message);",
      "        return message;",
      "    }",
      "",
      '    /// <summary>Walks every value once: nesting within <paramref name="maxDepth"/>, no extension types, no trailing bytes.</summary>',
      "    private static void CheckStructure(ReadOnlyMemory<byte> bytes, int maxDepth)",
      "    {",
      "        var reader = new MessagePackReader(bytes);",
      "        Span<long> remaining = stackalloc long[maxDepth + 1];",
      "        int depth = 0;",
      "        remaining[0] = 1;",
      "        while (true)",
      "        {",
      "            while (depth >= 0 && remaining[depth] == 0)",
      "            {",
      "                depth--;",
      "            }",
      "",
      "            if (depth < 0)",
      "            {",
      "                break;",
      "            }",
      "",
      "            remaining[depth]--;",
      "            switch (reader.NextMessagePackType)",
      "            {",
      "                case MessagePackType.Array:",
      "                case MessagePackType.Map:",
      "                    {",
      "                        bool isMap = reader.NextMessagePackType == MessagePackType.Map;",
      "                        long count = isMap ? reader.ReadMapHeader() * 2L : reader.ReadArrayHeader();",
      "                        if (depth + 1 > maxDepth)",
      "                        {",
      '                            throw new ProtocolMessageException("", "nesting deeper than " + maxDepth);',
      "                        }",
      "",
      "                        depth++;",
      "                        remaining[depth] = count;",
      "                        break;",
      "                    }",
      "",
      "                case MessagePackType.Extension:",
      '                    throw new ProtocolMessageException("", "extension types are not part of the protocol");',
      "                default:",
      "                    reader.Skip();",
      "                    break;",
      "            }",
      "        }",
      "",
      "        if (!reader.End)",
      "        {",
      '            throw new ProtocolMessageException("", "trailing bytes after the message");',
      "        }",
      "    }",
      "}",
    ];
  }
}
