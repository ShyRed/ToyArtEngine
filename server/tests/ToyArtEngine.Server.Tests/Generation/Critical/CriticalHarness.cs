using System.Text;
using System.Text.Json;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;
using CriticalParams = ToyArtEngine.Server.Generation.Critical.CriticalParams;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// Runs a Critical Generator the way the generation service does (M12 contract §5.3, §5.4) for
/// tests: spec defaults overlaid with the given params, step seed from the world seed, Chunk and
/// step id. Range sampling is the resolver's job and is not needed here.
/// </summary>
internal static class CriticalHarness
{
    /// <summary>The resolved params of a Generator: defaults, then <paramref name="paramsJson"/>.</summary>
    public static CriticalParams Params(ICriticalGenerator generator, string paramsJson = "{}")
    {
        var values = new SortedDictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var spec in generator.Params)
        {
            using var parsed = JsonDocument.Parse(spec.Default.Text);
            values[spec.Name] = parsed.RootElement.Clone();
        }

        using var given = JsonDocument.Parse(paramsJson);
        foreach (var property in given.RootElement.EnumerateObject())
        {
            if (!values.ContainsKey(property.Name))
            {
                throw new ArgumentException($"{generator.Name} has no param \"{property.Name}\"", nameof(paramsJson));
            }

            values[property.Name] = property.Value.Clone();
        }

        var canonical = new StringBuilder("{");
        foreach (var (name, value) in values)
        {
            canonical.Append(canonical.Length > 1 ? "," : "").Append('"').Append(JsonEncodedText.Encode(name).ToString()).Append('"').Append(':').Append(value.GetRawText());
        }

        return new CriticalParams(values, canonical.Append('}').ToString());
    }

    /// <summary>Generates one step for a Chunk; the step seed is <c>StepSeed(ChunkSeed(worldSeed, chunk), stepId)</c>.</summary>
    public static CriticalPayload Run(
        ICriticalGenerator generator,
        uint worldSeed,
        ChunkKey chunk,
        string stepId,
        string paramsJson = "{}",
        IReadOnlyDictionary<string, CriticalPayload>? earlier = null)
    {
        var seed = SeedHierarchy.StepSeed(SeedHierarchy.ChunkSeed(worldSeed, chunk.X, chunk.Z), stepId);
        var context = new CriticalGenerationContext(
            chunk, worldSeed, seed, stepId, Params(generator, paramsJson),
            earlier ?? new Dictionary<string, CriticalPayload>(StringComparer.Ordinal), CancellationToken.None);
        return generator.Generate(context);
    }
}
