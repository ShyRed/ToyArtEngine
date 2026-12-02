using System.Buffers;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Canonical JSON text of parsed values, as it goes into <see cref="CriticalParams.Canonical"/>, the
/// input hash and the golden file: object keys sorted ordinally, no whitespace, integers written as
/// integers and other numbers in the shortest round-trip form, strings with relaxed escaping.
/// </summary>
internal static class CanonicalJsonText
{
    /// <summary>The writer options of every canonical text (compact, relaxed escaping).</summary>
    public static readonly JsonWriterOptions Compact = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /// <summary>The canonical text of one value.</summary>
    /// <param name="value">The value.</param>
    /// <returns>Its canonical JSON text.</returns>
    public static string Of(JsonElement value)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer, Compact))
        {
            Write(writer, value);
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    /// <summary>The canonical text of an object of named values, sorted by name.</summary>
    /// <param name="values">The values by name.</param>
    /// <returns>The canonical JSON object text.</returns>
    public static string OfObject(IEnumerable<KeyValuePair<string, JsonElement>> values)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer, Compact))
        {
            writer.WriteStartObject();
            foreach (var (name, value) in values.OrderBy(pair => pair.Key, StringComparer.Ordinal))
            {
                writer.WritePropertyName(name);
                Write(writer, value);
            }

            writer.WriteEndObject();
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    /// <summary>Parses JSON text into a detached element.</summary>
    /// <param name="text">The JSON text.</param>
    /// <returns>The element (cloned; no document to dispose).</returns>
    /// <exception cref="JsonException">The text is not JSON.</exception>
    public static JsonElement Parse(string text)
    {
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    /// <summary>Writes <paramref name="value"/> canonically.</summary>
    /// <param name="writer">The writer.</param>
    /// <param name="value">The value.</param>
    public static void Write(Utf8JsonWriter writer, JsonElement value)
    {
        ArgumentNullException.ThrowIfNull(writer);
        switch (value.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in value.EnumerateObject().OrderBy(property => property.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    Write(writer, property.Value);
                }

                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in value.EnumerateArray())
                {
                    Write(writer, item);
                }

                writer.WriteEndArray();
                break;
            case JsonValueKind.Number when value.TryGetInt64(out var integer):
                writer.WriteNumberValue(integer);
                break;
            case JsonValueKind.Number:
                WriteNumber(writer, value.GetDouble());
                break;
            default:
                value.WriteTo(writer);
                break;
        }
    }

    /// <summary>Writes a number: as an integer when it is integral and safe, else shortest round-trip.</summary>
    /// <param name="writer">The writer.</param>
    /// <param name="number">A finite number.</param>
    public static void WriteNumber(Utf8JsonWriter writer, double number)
    {
        ArgumentNullException.ThrowIfNull(writer);
        const double SafeInteger = 9007199254740991;
        if (number == Math.Floor(number) && Math.Abs(number) <= SafeInteger)
        {
            writer.WriteNumberValue((long)number);
        }
        else
        {
            writer.WriteNumberValue(number);
        }
    }
}
