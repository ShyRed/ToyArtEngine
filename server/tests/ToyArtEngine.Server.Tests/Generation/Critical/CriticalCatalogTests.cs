using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// M12 contract §9.2: <c>schemas/critical-generators.json</c> is the critical catalog of the
/// built-in Generators (the document <c>GET /api/critical-generators</c> serves for them). Update
/// mode (<c>TOYART_UPDATE_GOLDEN=1</c>) rewrites it.
/// </summary>
public sealed class CriticalCatalogTests
{
    private static string CatalogPath => RepoPaths.Combine("schemas/critical-generators.json");

    [Fact]
    public void TheCatalogFileMatchesTheBuiltInGenerators()
    {
        var expected = Catalog(BuiltInCriticalGenerators.Create());
        if (CriticalGoldenTests.UpdateMode)
        {
            File.WriteAllText(CatalogPath, expected, new UTF8Encoding(false));
        }

        Assert.True(File.Exists(CatalogPath), "schemas/critical-generators.json is missing; run with TOYART_UPDATE_GOLDEN=1");
        Assert.True(
            File.ReadAllText(CatalogPath).ReplaceLineEndings("\n") == expected,
            "schemas/critical-generators.json differs from the registered built-in Generators; run with TOYART_UPDATE_GOLDEN=1");
    }

    [Fact]
    public void AddToyArtEngineRegistersTheThreeBuiltInGenerators()
    {
        using var host = new ToyArtTestHost();

        var names = host.Services.GetServices<ICriticalGenerator>().Select(generator => $"{generator.Name}@{generator.Version}:{generator.DataTag}").Order(StringComparer.Ordinal);

        Assert.Equal(["layout@1:201", "placements@1:202", "terrain@1:200"], names);
    }

    [Fact]
    public void EveryDefaultIsWithinItsOwnRangeAndKind()
    {
        foreach (var generator in BuiltInCriticalGenerators.Create())
        {
            foreach (var spec in generator.Params)
            {
                using var value = JsonDocument.Parse(spec.Default.Text);
                var kind = value.RootElement.ValueKind;
                switch (spec.Kind)
                {
                    case CriticalParamKind.Integer or CriticalParamKind.Number:
                        Assert.Equal(JsonValueKind.Number, kind);
                        Assert.InRange(value.RootElement.GetDouble(), spec.Min ?? double.MinValue, spec.Max ?? double.MaxValue);
                        break;
                    case CriticalParamKind.String:
                        Assert.Equal(JsonValueKind.String, kind);
                        break;
                    case CriticalParamKind.Json:
                        Assert.Equal(JsonValueKind.Array, kind);
                        break;
                }
            }
        }
    }

    /// <summary>The catalog document: generators sorted by name, absent optional fields omitted.</summary>
    internal static string Catalog(IEnumerable<ICriticalGenerator> generators)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            writer.WriteStartArray("generators");
            foreach (var generator in generators.OrderBy(generator => generator.Name, StringComparer.Ordinal))
            {
                writer.WriteStartObject();
                writer.WriteString("name", generator.Name);
                writer.WriteNumber("version", generator.Version);
                writer.WriteString("doc", generator.Doc);
                writer.WriteNumber("dataTag", generator.DataTag);
                writer.WriteString("output", generator.DataTag switch { 200 => "terrain", 201 => "layout", 202 => "placements", _ => "game" });
                writer.WriteStartArray("params");
                foreach (var spec in generator.Params)
                {
                    WriteParam(writer, spec);
                }

                writer.WriteEndArray();
                writer.WriteEndObject();
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return Encoding.UTF8.GetString(stream.ToArray()) + "\n";
    }

    private static void WriteParam(Utf8JsonWriter writer, CriticalParamSpec spec)
    {
        writer.WriteStartObject();
        writer.WriteString("name", spec.Name);
        writer.WriteString("kind", spec.Kind.ToString().ToLowerInvariant());
        writer.WriteString("doc", spec.Doc);
        writer.WritePropertyName("default");
        writer.WriteRawValue(spec.Default.Text);
        if (spec.Min is { } min)
        {
            writer.WriteNumber("min", min);
        }

        if (spec.Max is { } max)
        {
            writer.WriteNumber("max", max);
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
}
