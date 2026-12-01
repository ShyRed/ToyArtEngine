using System.Globalization;
using System.Text.Json;
using MessagePack;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// The helpers generated Game protocol code calls (M10 contract §4.4): typed MessagePack reads with
/// the schema's limits, write-side checks, JSON row reads for data tables and blob reads for
/// server-visible Components. Every failure is a <see cref="ProtocolMessageException"/> with an
/// empty path; generated code prepends the field path with <see cref="Within(ProtocolMessageException, string)"/>.
/// For generated code only; Game code uses the descriptors.
/// </summary>
public static class GamePayloadRuntime
{
    // ---- Whole payloads --------------------------------------------------------------------------

    /// <summary>Structure check, then <paramref name="read"/>, then no trailing bytes; MessagePack errors become <see cref="ProtocolMessageException"/>.</summary>
    /// <typeparam name="T">The payload type.</typeparam>
    /// <param name="bytes">The payload bytes.</param>
    /// <param name="maxDepth">The deepest nesting allowed.</param>
    /// <param name="read">The generated reader.</param>
    /// <returns>The value.</returns>
    public static T Decode<T>(ReadOnlyMemory<byte> bytes, int maxDepth, PayloadReader<T> read)
    {
        ArgumentNullException.ThrowIfNull(read);
        CheckStructure(bytes, maxDepth);
        try
        {
            var reader = new MessagePackReader(bytes);
            var value = read(ref reader);
            return reader.End ? value : throw new ProtocolMessageException("", "trailing bytes after the payload");
        }
        catch (ProtocolMessageException)
        {
            throw;
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or EndOfStreamException or InvalidOperationException or OverflowException)
        {
            throw new ProtocolMessageException("", "malformed MessagePack: " + exception.Message, exception);
        }
    }

    /// <summary>Walks every value once: one value, nesting within <paramref name="maxDepth"/>, no extension types.</summary>
    /// <param name="bytes">The payload bytes.</param>
    /// <param name="maxDepth">The deepest nesting allowed.</param>
    public static void CheckStructure(ReadOnlyMemory<byte> bytes, int maxDepth)
    {
        try
        {
            var reader = new MessagePackReader(bytes);
            Span<long> remaining = stackalloc long[maxDepth + 1];
            var depth = 0;
            remaining[0] = 1;
            while (true)
            {
                while (depth >= 0 && remaining[depth] == 0)
                {
                    depth--;
                }

                if (depth < 0)
                {
                    break;
                }

                remaining[depth]--;
                switch (reader.NextMessagePackType)
                {
                    case MessagePackType.Array:
                    case MessagePackType.Map:
                        {
                            var isMap = reader.NextMessagePackType == MessagePackType.Map;
                            long count = isMap ? reader.ReadMapHeader() * 2L : reader.ReadArrayHeader();
                            if (depth + 1 > maxDepth)
                            {
                                throw new ProtocolMessageException("", "nesting deeper than " + maxDepth.ToString(CultureInfo.InvariantCulture));
                            }

                            depth++;
                            remaining[depth] = count;
                            break;
                        }

                    case MessagePackType.Extension:
                        throw new ProtocolMessageException("", "extension types are not part of the protocol");
                    default:
                        reader.Skip();
                        break;
                }
            }

            if (!reader.End)
            {
                throw new ProtocolMessageException("", "trailing bytes after the payload");
            }
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or EndOfStreamException or InvalidOperationException or OverflowException)
        {
            throw new ProtocolMessageException("", "malformed MessagePack: " + exception.Message, exception);
        }
    }

    // ---- Paths -------------------------------------------------------------------------------------

    /// <summary>The same error one field deeper: <paramref name="segment"/> goes in front of its path.</summary>
    /// <param name="exception">The inner error.</param>
    /// <param name="segment">A field name; empty leaves the path unchanged.</param>
    /// <returns>The error to throw.</returns>
    public static ProtocolMessageException Within(ProtocolMessageException exception, string segment)
    {
        ArgumentNullException.ThrowIfNull(exception);
        if (string.IsNullOrEmpty(segment))
        {
            return exception;
        }

        var inner = exception.Path;
        var path = inner.Length == 0 ? segment : inner.StartsWith('[') ? segment + inner : segment + "." + inner;
        return new ProtocolMessageException(path, exception.Rule, exception.InnerException);
    }

    /// <summary>The same error inside array item <paramref name="index"/>.</summary>
    /// <param name="exception">The inner error.</param>
    /// <param name="index">The item index.</param>
    /// <returns>The error to throw.</returns>
    public static ProtocolMessageException Within(ProtocolMessageException exception, int index)
    {
        ArgumentNullException.ThrowIfNull(exception);
        var head = "[" + index.ToString(CultureInfo.InvariantCulture) + "]";
        var inner = exception.Path;
        var path = inner.Length == 0 ? head : inner.StartsWith('[') ? head + inner : head + "." + inner;
        return new ProtocolMessageException(path, exception.Rule, exception.InnerException);
    }

    /// <summary>The error of a missing required struct.</summary>
    /// <returns>The error to throw.</returns>
    public static ProtocolMessageException MissingStruct() => new("", "required struct is missing");

    // ---- MessagePack reads -------------------------------------------------------------------------

    /// <summary>Reads a struct's array header (its field count).</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The field count.</returns>
    public static int ReadFieldCount(ref MessagePackReader reader)
    {
        Expect(ref reader, MessagePackType.Array, "an array of fields");
        return reader.ReadArrayHeader();
    }

    /// <summary>Reads an array header and refuses one longer than <paramref name="maxItems"/>.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="maxItems">The limit.</param>
    /// <returns>The length.</returns>
    public static int ReadArrayLength(ref MessagePackReader reader, int maxItems)
    {
        Expect(ref reader, MessagePackType.Array, "an array");
        var length = reader.ReadArrayHeader();
        return length <= maxItems ? length : throw Rule($"{length} items exceed the limit of {maxItems}");
    }

    /// <summary>Consumes a nil and returns true, or returns false and leaves the value.</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>True when the value was nil.</returns>
    public static bool TryReadNil(ref MessagePackReader reader) => reader.TryReadNil();

    /// <summary>Reads a bool.</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The value.</returns>
    public static bool ReadBool(ref MessagePackReader reader)
    {
        Expect(ref reader, MessagePackType.Boolean, "a bool");
        return reader.ReadBoolean();
    }

    /// <summary>Reads an int32 within [<paramref name="min"/>, <paramref name="max"/>].</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static int ReadInt32(ref MessagePackReader reader, long min, long max) => (int)ReadInteger(ref reader, min, max);

    /// <summary>Reads a uint32 within [<paramref name="min"/>, <paramref name="max"/>].</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static uint ReadUInt32(ref MessagePackReader reader, long min, long max) => (uint)ReadInteger(ref reader, min, max);

    /// <summary>Reads an int64 within [<paramref name="min"/>, <paramref name="max"/>].</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static long ReadInt64(ref MessagePackReader reader, long min, long max) => ReadInteger(ref reader, min, max);

    /// <summary>Reads a float32 (an integer or a float64 is accepted, as the TS reader does).</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The value.</returns>
    public static float ReadFloat32(ref MessagePackReader reader) => (float)ReadFloat64(ref reader);

    /// <summary>Reads a float64 (an integer or a float32 is accepted).</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The value.</returns>
    public static double ReadFloat64(ref MessagePackReader reader)
    {
        var type = reader.NextMessagePackType;
        if (type == MessagePackType.Integer)
        {
            return reader.ReadInt64();
        }

        Expect(ref reader, MessagePackType.Float, "a number");
        return reader.ReadDouble();
    }

    /// <summary>Reads a string of at most <paramref name="maxLength"/> UTF-16 code units.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="maxLength">The limit.</param>
    /// <returns>The value.</returns>
    public static string ReadString(ref MessagePackReader reader, int maxLength)
    {
        Expect(ref reader, MessagePackType.String, "a string");
        var value = reader.ReadString() ?? "";
        CheckString(value, maxLength);
        return value;
    }

    /// <summary>Reads bytes, at most <paramref name="maxBytes"/>.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="maxBytes">The limit.</param>
    /// <returns>A copy of the bytes.</returns>
    public static byte[] ReadBytes(ref MessagePackReader reader, int maxBytes)
    {
        Expect(ref reader, MessagePackType.Binary, "bytes");
        var bytes = reader.ReadBytes() is { } sequence ? System.Buffers.BuffersExtensions.ToArray(sequence) : [];
        CheckBytes(bytes, maxBytes);
        return bytes;
    }

    /// <summary>Reads an enum's wire index; it must be below <paramref name="count"/>.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="count">The member count.</param>
    /// <returns>The index.</returns>
    public static int ReadEnum(ref MessagePackReader reader, int count) => (int)ReadInteger(ref reader, 0, count - 1);

    /// <summary>Reads a blob's map header (a Component's fields by name).</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The entry count.</returns>
    public static int ReadMapCount(ref MessagePackReader reader)
    {
        Expect(ref reader, MessagePackType.Map, "a map of fields");
        return reader.ReadMapHeader();
    }

    /// <summary>Reads a blob map key (a field name).</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The key.</returns>
    public static string ReadMapKey(ref MessagePackReader reader)
    {
        Expect(ref reader, MessagePackType.String, "a string map key");
        return reader.ReadString() ?? "";
    }

    /// <summary>Reads a blob int32: an integer, or a float64 with an integral value.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static int ReadBlobInt32(ref MessagePackReader reader, long min, long max) => (int)ReadBlobInteger(ref reader, min, max);

    /// <summary>Reads a blob uint32 (see <see cref="ReadBlobInt32"/>).</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static uint ReadBlobUInt32(ref MessagePackReader reader, long min, long max) => (uint)ReadBlobInteger(ref reader, min, max);

    /// <summary>Reads a blob int64 (see <see cref="ReadBlobInt32"/>).</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static long ReadBlobInt64(ref MessagePackReader reader, long min, long max) => ReadBlobInteger(ref reader, min, max);

    // ---- Write-side checks ---------------------------------------------------------------------

    /// <summary>Throws when a required struct is null.</summary>
    /// <param name="value">The struct value.</param>
    public static void RequireStruct(object? value)
    {
        if (value is null)
        {
            throw MissingStruct();
        }
    }

    /// <summary>Throws when <paramref name="value"/> is outside [<paramref name="min"/>, <paramref name="max"/>].</summary>
    /// <param name="value">The value.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    public static void CheckInt(long value, long min, long max)
    {
        if (value < min || value > max)
        {
            throw Rule($"{value} is not in {min}..{max}");
        }
    }

    /// <summary>Throws when <paramref name="value"/> is null or longer than <paramref name="maxLength"/> UTF-16 code units.</summary>
    /// <param name="value">The value.</param>
    /// <param name="maxLength">The limit.</param>
    public static void CheckString(string? value, int maxLength)
    {
        if (value is null)
        {
            throw Fail("required string is missing");
        }

        if (value.Length > maxLength)
        {
            throw Rule($"{value.Length} characters exceed the limit of {maxLength}");
        }
    }

    /// <summary>Throws when <paramref name="value"/> is null or longer than <paramref name="maxBytes"/>.</summary>
    /// <param name="value">The value.</param>
    /// <param name="maxBytes">The limit.</param>
    public static void CheckBytes(byte[]? value, int maxBytes)
    {
        if (value is null)
        {
            throw Fail("required bytes are missing");
        }

        if (value.Length > maxBytes)
        {
            throw Rule($"{value.Length} bytes exceed the limit of {maxBytes}");
        }
    }

    /// <summary>Throws when <paramref name="value"/> is not an index below <paramref name="count"/>.</summary>
    /// <param name="value">The enum's integer value.</param>
    /// <param name="count">The member count.</param>
    public static void CheckEnum(int value, int count)
    {
        if (value < 0 || value >= count)
        {
            throw Rule($"enum value {value} is not in 0..{count - 1}");
        }
    }

    /// <summary>Throws when <paramref name="items"/> is null or longer than <paramref name="maxItems"/>.</summary>
    /// <typeparam name="T">The item type.</typeparam>
    /// <param name="items">The array.</param>
    /// <param name="maxItems">The limit.</param>
    public static void CheckArray<T>(T[]? items, int maxItems)
    {
        if (items is null)
        {
            throw Fail("required array is missing");
        }

        if (items.Length > maxItems)
        {
            throw Rule($"{items.Length} items exceed the limit of {maxItems}");
        }
    }

    // ---- JSON rows -------------------------------------------------------------------------------

    /// <summary>Requires the current token to be <c>StartObject</c>.</summary>
    /// <param name="reader">The reader.</param>
    public static void JsonStartObject(ref Utf8JsonReader reader) => ExpectJson(ref reader, JsonTokenType.StartObject, "an object");

    /// <summary>Requires the current token to be <c>StartArray</c>.</summary>
    /// <param name="reader">The reader.</param>
    public static void JsonStartArray(ref Utf8JsonReader reader) => ExpectJson(ref reader, JsonTokenType.StartArray, "an array");

    /// <summary>Moves to the next property's value; false at the object's end.</summary>
    /// <param name="reader">The reader, inside an object.</param>
    /// <param name="name">The property name.</param>
    /// <returns>True when a property follows.</returns>
    public static bool JsonNextProperty(ref Utf8JsonReader reader, out string name)
    {
        ReadJson(ref reader);
        if (reader.TokenType == JsonTokenType.EndObject)
        {
            name = "";
            return false;
        }

        name = reader.GetString() ?? "";
        ReadJson(ref reader);
        return true;
    }

    /// <summary>Moves to the next array item; false at the array's end. Refuses more than <paramref name="maxItems"/>.</summary>
    /// <param name="reader">The reader, inside an array.</param>
    /// <param name="maxItems">The limit.</param>
    /// <param name="count">The items read so far.</param>
    /// <returns>True when an item follows.</returns>
    public static bool JsonNextItem(ref Utf8JsonReader reader, int maxItems, int count)
    {
        ReadJson(ref reader);
        if (reader.TokenType == JsonTokenType.EndArray)
        {
            return false;
        }

        return count < maxItems ? true : throw Rule($"more than {maxItems} items");
    }

    /// <summary>True when the current token is <c>null</c>.</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>Whether the value is null.</returns>
    public static bool JsonIsNull(ref Utf8JsonReader reader) => reader.TokenType == JsonTokenType.Null;

    /// <summary>Reads a JSON bool.</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The value.</returns>
    public static bool JsonBool(ref Utf8JsonReader reader) =>
        reader.TokenType switch
        {
            JsonTokenType.True => true,
            JsonTokenType.False => false,
            _ => throw Fail("expected a bool"),
        };

    /// <summary>Reads a JSON integer as int32 within the limits.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static int JsonInt32(ref Utf8JsonReader reader, long min, long max) => (int)JsonInteger(ref reader, min, max);

    /// <summary>Reads a JSON integer as uint32 within the limits.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static uint JsonUInt32(ref Utf8JsonReader reader, long min, long max) => (uint)JsonInteger(ref reader, min, max);

    /// <summary>Reads a JSON integer as int64 within the limits.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="min">The inclusive minimum.</param>
    /// <param name="max">The inclusive maximum.</param>
    /// <returns>The value.</returns>
    public static long JsonInt64(ref Utf8JsonReader reader, long min, long max) => JsonInteger(ref reader, min, max);

    /// <summary>Reads a JSON number.</summary>
    /// <param name="reader">The reader.</param>
    /// <returns>The value.</returns>
    public static double JsonFloat64(ref Utf8JsonReader reader)
    {
        ExpectJson(ref reader, JsonTokenType.Number, "a number");
        return reader.GetDouble();
    }

    /// <summary>Reads a JSON string of at most <paramref name="maxLength"/> UTF-16 code units.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="maxLength">The limit.</param>
    /// <returns>The value.</returns>
    public static string JsonString(ref Utf8JsonReader reader, int maxLength)
    {
        ExpectJson(ref reader, JsonTokenType.String, "a string");
        var value = reader.GetString() ?? "";
        CheckString(value, maxLength);
        return value;
    }

    /// <summary>Reads base64 JSON bytes, at most <paramref name="maxBytes"/>.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="maxBytes">The limit.</param>
    /// <returns>The bytes.</returns>
    public static byte[] JsonBytes(ref Utf8JsonReader reader, int maxBytes)
    {
        ExpectJson(ref reader, JsonTokenType.String, "base64 bytes");
        if (!reader.TryGetBytesFromBase64(out var bytes))
        {
            throw Fail("not valid base64");
        }

        CheckBytes(bytes, maxBytes);
        return bytes;
    }

    /// <summary>Reads an enum member name; returns its index in <paramref name="names"/>.</summary>
    /// <param name="reader">The reader.</param>
    /// <param name="names">The member names in wire order.</param>
    /// <returns>The index.</returns>
    public static int JsonEnum(ref Utf8JsonReader reader, string[] names)
    {
        ArgumentNullException.ThrowIfNull(names);
        ExpectJson(ref reader, JsonTokenType.String, "an enum member name");
        var name = reader.GetString();
        var index = Array.IndexOf(names, name);
        return index >= 0 ? index : throw Rule($"\"{name}\" is not one of {string.Join(", ", names)}");
    }

    // ---- Internals -------------------------------------------------------------------------------

    private static long ReadInteger(ref MessagePackReader reader, long min, long max)
    {
        Expect(ref reader, MessagePackType.Integer, "an integer");
        var value = reader.ReadInt64();
        CheckInt(value, min, max);
        return value;
    }

    private static long ReadBlobInteger(ref MessagePackReader reader, long min, long max)
    {
        if (reader.NextMessagePackType == MessagePackType.Float)
        {
            var number = reader.ReadDouble();
            if (number != Math.Floor(number) || double.IsInfinity(number))
            {
                throw Fail("expected an integer, got " + number.ToString(CultureInfo.InvariantCulture));
            }

            CheckInt(number < long.MinValue || number > long.MaxValue ? long.MaxValue : (long)number, min, max);
            return (long)number;
        }

        return ReadInteger(ref reader, min, max);
    }

    private static long JsonInteger(ref Utf8JsonReader reader, long min, long max)
    {
        ExpectJson(ref reader, JsonTokenType.Number, "an integer");
        if (!reader.TryGetInt64(out var value))
        {
            throw Fail("expected an integer");
        }

        CheckInt(value, min, max);
        return value;
    }

    private static void Expect(ref MessagePackReader reader, MessagePackType type, string what)
    {
        if (reader.End)
        {
            throw Fail("expected " + what + ", got the end of the payload");
        }

        if (reader.NextMessagePackType != type)
        {
            throw Fail("expected " + what + ", got " + reader.NextMessagePackType.ToString());
        }
    }

    private static void ExpectJson(ref Utf8JsonReader reader, JsonTokenType type, string what)
    {
        if (reader.TokenType != type)
        {
            throw Fail("expected " + what + ", got " + reader.TokenType.ToString());
        }
    }

    private static void ReadJson(ref Utf8JsonReader reader)
    {
        if (!reader.Read())
        {
            throw Fail("unexpected end of the JSON document");
        }
    }

    private static ProtocolMessageException Rule(FormattableString rule) => new("", rule.ToString(CultureInfo.InvariantCulture));

    private static ProtocolMessageException Fail(string rule) => new("", rule);
}
