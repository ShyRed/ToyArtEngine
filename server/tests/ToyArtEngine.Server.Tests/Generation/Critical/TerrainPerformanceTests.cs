using System.Diagnostics;
using System.Globalization;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// Exit criterion 2 (M12 contract §8.1, §18.1): one 65 × 65 terrain Chunk is generated in at most
/// 20 ms: warm-ups for at least <see cref="WarmUpMs"/> (so tiered JIT reaches optimized code, as
/// on a running server), then the median of 9 <c>Generate</c> calls.
/// </summary>
public sealed class TerrainPerformanceTests
{
    private const double BudgetMs = 20;
    private const int WarmUps = 3;
    private const double WarmUpMs = 500;
    private const int Measured = 9;

    [Fact]
    [Trait("Category", "Performance")]
    public void A65By65ChunkTakesAtMost20Milliseconds()
    {
        var generator = new TerrainGenerator();
        var parameters = CriticalHarness.Params(generator);
        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal);
        var timings = new List<double>();
        var warmUpStarted = Stopwatch.GetTimestamp();
        var warmUps = 0;
        while (warmUps < WarmUps || Stopwatch.GetElapsedTime(warmUpStarted).TotalMilliseconds < WarmUpMs)
        {
            Run(generator, parameters, earlier, -1 - warmUps);
            warmUps++;
        }

        for (var run = 0; run < Measured; run++)
        {
            var started = Stopwatch.GetTimestamp();
            Run(generator, parameters, earlier, run);
            timings.Add(Stopwatch.GetElapsedTime(started).TotalMilliseconds);
        }

        timings.Sort();
        var median = timings[Measured / 2];
        var all = string.Join(", ", timings.Select(ms => ms.ToString("F2", CultureInfo.InvariantCulture)));
        Assert.True(median <= BudgetMs, string.Create(CultureInfo.InvariantCulture, $"median {median:F2} ms of {Measured} runs is over the {BudgetMs} ms budget ({all})"));
    }

    private static void Run(TerrainGenerator generator, CriticalParams parameters, Dictionary<string, CriticalPayload> earlier, int index)
    {
        var chunk = new ChunkKey(index, -index);
        var seed = SeedHierarchy.StepSeed(SeedHierarchy.ChunkSeed(42, chunk.X, chunk.Z), "terrain");
        generator.Generate(new CriticalGenerationContext(chunk, 42, seed, "terrain", parameters, earlier, CancellationToken.None));
    }
}
