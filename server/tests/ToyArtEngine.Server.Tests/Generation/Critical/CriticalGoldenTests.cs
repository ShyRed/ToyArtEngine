using System.Text.Json.Nodes;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.Tests.TestServer;
using ToyArtEngine.Server.World;
using Xunit;
using GoldenFile = ToyArtEngine.Server.Generation.Critical.Internal.CriticalGoldenFile;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// QA-05, exit criterion 1 (M12 contract §9.1): every built-in Critical Generator reproduces the
/// SHA-256 of every golden entry, through the public <see cref="CriticalGoldenSet"/>. Runs in every
/// <c>dotnet test</c>, so on windows-x64, linux-x64 and linux-arm64. <c>TOYART_UPDATE_GOLDEN=1</c>
/// fills in template entries and new versions and refuses to rewrite an existing hash.
/// </summary>
public sealed class CriticalGoldenTests : IDisposable
{
    /// <summary>Entries each built-in Generator version needs.</summary>
    private const int MinimumEntries = 6;

    private readonly string _folder = Path.Combine(Path.GetTempPath(), "toyart-tests", "builtin-golden-" + Guid.NewGuid().ToString("N"));

    /// <summary>True when the run may add golden entries and rewrite generated test files.</summary>
    internal static bool UpdateMode => Environment.GetEnvironmentVariable("TOYART_UPDATE_GOLDEN") == "1";

    private static string GoldenPath => RepoPaths.Combine("server/tests/ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json");

    /// <inheritdoc />
    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, recursive: true);
        }
    }

    [Fact]
    public void BuiltInGeneratorsReproduceEveryGoldenHash()
    {
        var generators = BuiltInCriticalGenerators.Create();
        var set = CriticalGoldenSet.Load(GoldenPath);
        if (UpdateMode)
        {
            var refusals = set.Update(generators, GoldenPath);
            Assert.True(refusals.Count == 0, string.Join("\n", refusals));
        }

        var problems = set.Verify(generators);

        Assert.True(problems.Count == 0, string.Join("\n", problems));
    }

    [Fact]
    public void GoldenEntriesCoverTheRequiredSeedsChunksAndChains()
    {
        var (_, entries) = GoldenFile.Parse(File.ReadAllText(GoldenPath));

        foreach (var generator in new[] { "terrain", "layout", "placements", "walkable" })
        {
            var own = entries.Where(entry => entry.Generator == generator).ToList();
            Assert.True(own.Count >= MinimumEntries, $"{generator} has {own.Count} golden entries, fewer than {MinimumEntries}");
            Assert.Equal([0u, 1u, 42u, 4294967295u], own.Select(entry => entry.WorldSeed).Distinct().Order().Take(4));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(0, 0));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(-1, 3));
            Assert.Contains(own, entry => entry.Chunk == new ChunkKey(33554431, -33554431));
            Assert.Contains(own, entry => !entry.Params.EnumerateObject().Any());
            Assert.Contains(own, entry => entry.Params.EnumerateObject().Any());
        }

        Assert.Contains(entries, entry => entry.Generator == "placements"
            && entry.Earlier.Select(index => entries[index].Generator).Order().SequenceEqual(["layout", "terrain"]));
        foreach (var chain in new[] { new[] { "terrain" }, ["layout"], ["layout", "placements", "terrain"] })
        {
            Assert.Contains(entries, entry => entry.Generator == "walkable"
                && entry.Earlier.Select(index => entries[index].Generator).Order().SequenceEqual(chain));
        }
    }

    [Fact]
    public void UpdateRefusesAChangedHashOfTheBuiltInSet()
    {
        Directory.CreateDirectory(_folder);
        var path = Path.Combine(_folder, "critical-golden.json");
        var json = JsonNode.Parse(File.ReadAllText(GoldenPath))!;
        json["entries"]![0]!["hash"] = new string('0', 64);
        File.WriteAllText(path, json.ToJsonString());
        var generators = BuiltInCriticalGenerators.Create();
        var set = CriticalGoldenSet.Load(path);

        var refusals = set.Update(generators, path);
        var problems = set.Verify(generators);

        Assert.Single(refusals);
        Assert.Contains(problems, problem => problem.Contains("changed", StringComparison.Ordinal) && problem.Contains("bump its Generator Version", StringComparison.Ordinal));
    }
}
