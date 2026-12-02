using System.Text.Json;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.World;
using CriticalParams = ToyArtEngine.Server.Generation.Critical.CriticalParams;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// Runs a Critical Generator the way the generation service does (M12 contract §5.3, §5.4) for
/// tests: params resolved by the engine's resolver (defaults, then the given params), step seed
/// from the world seed, Chunk and step id.
/// </summary>
internal static class CriticalHarness
{
    /// <summary>The resolved params of a Generator: defaults, then <paramref name="paramsJson"/>.</summary>
    public static CriticalParams Params(ICriticalGenerator generator, string paramsJson = "{}", string stepId = "step", uint stepSeed = 0)
    {
        using var given = JsonDocument.Parse(paramsJson);
        var problems = new List<string>();
        var resolved = CriticalParamResolver.Resolve(generator, stepId, stepSeed, given.RootElement, new Dictionary<string, string>(), problems);
        return resolved ?? throw new ArgumentException(string.Join("; ", problems), nameof(paramsJson));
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
            chunk, worldSeed, seed, stepId, Params(generator, paramsJson, stepId, seed),
            earlier ?? new Dictionary<string, CriticalPayload>(StringComparer.Ordinal), CancellationToken.None);
        return generator.Generate(context);
    }
}
