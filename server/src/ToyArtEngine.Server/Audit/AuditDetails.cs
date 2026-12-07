using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ToyArtEngine.Server.Audit;

/// <summary>
/// The <c>details</c> column as canonical JSON (M17 contract §9.1): object keys sorted ordinally at
/// every level, no whitespace. Written with a <see cref="Utf8JsonWriter"/> walk, so it needs no
/// reflection metadata (Native AOT safe).
/// </summary>
internal static class AuditDetails
{
    /// <summary>The canonical text of <paramref name="details"/>; <c>{}</c> for null.</summary>
    /// <param name="details">The details object, or null.</param>
    /// <returns>The JSON text.</returns>
    public static string Canonical(JsonObject? details)
    {
        if (details is null)
        {
            return "{}";
        }

        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            Write(writer, details);
        }

        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    /// <summary>A list of strings (roles, …) as a JSON array, distinct and sorted ordinally.</summary>
    /// <param name="values">The strings.</param>
    /// <returns>The array.</returns>
    public static JsonArray Strings(IEnumerable<string> values)
    {
        ArgumentNullException.ThrowIfNull(values);
        var array = new JsonArray();
        foreach (var value in values.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal))
        {
            array.Add((JsonNode)value);
        }

        return array;
    }

    private static void Write(Utf8JsonWriter writer, JsonNode? node)
    {
        switch (node)
        {
            case null:
                writer.WriteNullValue();
                break;
            case JsonObject value:
                writer.WriteStartObject();
                foreach (var (key, child) in value.OrderBy(pair => pair.Key, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(key);
                    Write(writer, child);
                }

                writer.WriteEndObject();
                break;
            case JsonArray array:
                writer.WriteStartArray();
                foreach (var child in array)
                {
                    Write(writer, child);
                }

                writer.WriteEndArray();
                break;
            default:
                node.WriteTo(writer);
                break;
        }
    }
}
