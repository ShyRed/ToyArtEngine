using System.Buffers;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// The critical catalog document (M12 contract §9.2): <c>{ "generators": [ { name, version, doc,
/// dataTag, output, params: [ { name, kind, doc, default, min, max, unit, values } ] } ] }</c>,
/// one entry per registered Generator Version (M13 §14.1), sorted by name, then version, absent optional fields omitted. <c>GET /api/critical-generators</c> serves it, and
/// <c>schemas/critical-generators.json</c> holds the same text for the built-in Generators.
/// </summary>
internal static class CriticalCatalog
{
    /// <summary>The <c>output</c> of a Critical Data tag: the built-in tags by name, every other tag <c>"game"</c>.</summary>
    /// <param name="dataTag">The tag.</param>
    /// <returns><c>"terrain"</c>, <c>"layout"</c>, <c>"placements"</c> or <c>"game"</c>.</returns>
    public static string OutputOf(int dataTag) => dataTag switch
    {
        200 => "terrain",
        201 => "layout",
        202 => "placements",
        _ => "game",
    };

    /// <summary>The <c>kind</c> of a param in the catalog.</summary>
    /// <param name="kind">The param kind.</param>
    /// <returns>The lower-case kind name.</returns>
    public static string KindOf(CriticalParamKind kind) => kind switch
    {
        CriticalParamKind.Integer => "integer",
        CriticalParamKind.Number => "number",
        CriticalParamKind.Boolean => "boolean",
        CriticalParamKind.String => "string",
        CriticalParamKind.Enum => "enum",
        _ => "json",
    };

    /// <summary>The catalog as indented JSON with LF line endings and a final newline.</summary>
    /// <param name="generators">The Generators, every registered version (sorted here by name, then version).</param>
    /// <returns>The document text.</returns>
    public static string ToJson(IEnumerable<ICriticalGenerator> generators)
    {
        ArgumentNullException.ThrowIfNull(generators);
        var buffer = new ArrayBufferWriter<byte>();
        var options = new JsonWriterOptions { Indented = true, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
        using (var writer = new Utf8JsonWriter(buffer, options))
        {
            writer.WriteStartObject();
            writer.WriteStartArray("generators");
            foreach (var generator in generators.OrderBy(generator => generator.Name, StringComparer.Ordinal).ThenBy(generator => generator.Version))
            {
                WriteGenerator(writer, generator);
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan) + "\n";
    }

    private static void WriteGenerator(Utf8JsonWriter writer, ICriticalGenerator generator)
    {
        writer.WriteStartObject();
        writer.WriteString("name", generator.Name);
        writer.WriteNumber("version", generator.Version);
        writer.WriteString("doc", generator.Doc);
        writer.WriteNumber("dataTag", generator.DataTag);
        writer.WriteString("output", OutputOf(generator.DataTag));
        writer.WriteStartArray("params");
        foreach (var spec in generator.Params)
        {
            writer.WriteStartObject();
            writer.WriteString("name", spec.Name);
            writer.WriteString("kind", KindOf(spec.Kind));
            writer.WriteString("doc", spec.Doc);
            writer.WritePropertyName("default");
            CanonicalJsonText.Write(writer, CanonicalJsonText.Parse(spec.Default.Text));
            if (spec.Min is { } min)
            {
                writer.WritePropertyName("min");
                CanonicalJsonText.WriteNumber(writer, min);
            }

            if (spec.Max is { } max)
            {
                writer.WritePropertyName("max");
                CanonicalJsonText.WriteNumber(writer, max);
            }

            if (spec.Unit is { } unit)
            {
                writer.WriteString("unit", unit);
            }

            if (spec.Values is { } values)
            {
                writer.WriteStartArray("values");
                foreach (var value in values)
                {
                    writer.WriteStringValue(value);
                }

                writer.WriteEndArray();
            }

            writer.WriteEndObject();
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }
}
