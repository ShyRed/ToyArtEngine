using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// QA-05, exit criterion 1 (M12 contract §9.1): every built-in Critical Generator reproduces the
/// SHA-256 of every golden entry. Runs in every <c>dotnet test</c>, so on windows-x64, linux-x64 and
/// linux-arm64. <c>TOYART_UPDATE_GOLDEN=1</c> adds entries for new versions and refuses to rewrite
/// an existing hash.
/// </summary>
public sealed class CriticalGoldenTests
{
    /// <summary>Entries each built-in Generator version needs.</summary>
    private const int MinimumEntries = 6;

    /// <summary>True when the run may add golden entries and rewrite generated test files.</summary>
    internal static bool UpdateMode => Environment.GetEnvironmentVariable("TOYART_UPDATE_GOLDEN") == "1";

    [Fact]
    public void BuiltInGeneratorsReproduceEveryGoldenHash()
    {
        var generators = BuiltInCriticalGenerators.Create();
        var entries = CriticalGoldenFile.Load();
        if (UpdateMode)
        {
            var (updated, refusals) = CriticalGoldenCases.Update(entries, generators);
            Assert.True(refusals.Count == 0, string.Join("\n", refusals));
            CriticalGoldenFile.Save(updated);
            entries = CriticalGoldenFile.Load();
        }

        var problems = CriticalGoldenFile.Verify(entries, generators, MinimumEntries);

        Assert.True(problems.Count == 0, string.Join("\n", problems));
    }

    [Fact]
    public void GoldenEntriesCoverTheRequiredSeedsChunksAndChains()
    {
        var entries = CriticalGoldenFile.Load();

        foreach (var generator in new[] { "terrain", "layout", "placements" })
        {
            var own = entries.Where(entry => entry.Generator == generator).ToList();
            Assert.Equal([0u, 1u, 42u, 4294967295u], own.Select(entry => entry.WorldSeed).Distinct().Order().Take(4));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(0, 0));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(-1, 3));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(33554431, -33554431));
            Assert.Contains(own, entry => entry.ParamsJson.Trim() == "{}");
            Assert.Contains(own, entry => entry.ParamsJson.Trim() != "{}");
        }

        Assert.Contains(entries, entry => entry.Generator == "placements"
            && entry.Earlier.Select(index => entries[index].Generator).Order().SequenceEqual(["layout", "terrain"]));
    }

    [Fact]
    public void TheTestUpdaterRefusesAChangedHash()
    {
        var generators = BuiltInCriticalGenerators.Create();
        var entries = CriticalGoldenFile.Load();
        entries[0] = entries[0] with { Hash = new string('0', 64) };

        var (_, refusals) = CriticalGoldenCases.Update(entries, generators);
        var problems = CriticalGoldenFile.Verify(entries, generators, MinimumEntries);

        Assert.Single(refusals);
        Assert.Contains(problems, problem => problem.Contains("changed: bump its Generator Version", StringComparison.Ordinal));
    }
}
