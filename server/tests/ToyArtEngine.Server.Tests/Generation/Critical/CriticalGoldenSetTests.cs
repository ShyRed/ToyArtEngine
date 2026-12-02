using System.Text.Json;
using ToyArtEngine.Server.Generation.Critical;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// M12 contract §9.1, exit criterion 1: the golden set verifies outputs, update mode adds and
/// removes versions, and it refuses to change the hash of an existing version.
/// </summary>
public sealed class CriticalGoldenSetTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "toyart-tests", "golden-" + Guid.NewGuid().ToString("N"));

    public CriticalGoldenSetTests() => CriticalTestKit.EnsureRegistered();

    private string FilePath => Path.Combine(_folder, "critical-golden.json");

    [Fact]
    public void UpdateWritesDefaultEntriesForANewGeneratorAndVerifyThenPasses()
    {
        var ground = new FakeGenerator("ground");
        var set = CriticalGoldenSet.Load(FilePath);

        Assert.Equal(["`ground@1` has no golden entries: run the tests with TOYART_UPDATE_GOLDEN=1"], set.Verify([ground]));
        Assert.Empty(set.Update([ground], FilePath));

        var reloaded = CriticalGoldenSet.Load(FilePath);
        Assert.Equal(12, reloaded.Count);
        Assert.Empty(reloaded.Verify([ground]));
        using var json = JsonDocument.Parse(File.ReadAllText(FilePath));
        var first = json.RootElement.GetProperty("entries")[0];
        Assert.Equal(64, first.GetProperty("hash").GetString()!.Length);
        Assert.True(first.GetProperty("bytes").GetInt32() > 0);
        Assert.Equal(4294967295u, json.RootElement.GetProperty("entries")[3].GetProperty("worldSeed").GetUInt32());
        Assert.Equal(-33_554_431, json.RootElement.GetProperty("entries")[11].GetProperty("chunk").GetProperty("z").GetInt32());
        Assert.DoesNotContain("\r", File.ReadAllText(FilePath), StringComparison.Ordinal);
    }

    [Fact]
    public void AChangedOutputFailsVerifyAndUpdateRefusesToRewriteIt()
    {
        var ground = new FakeGenerator("ground");
        Assert.Empty(CriticalGoldenSet.Load(FilePath).Update([ground], FilePath));
        var before = File.ReadAllText(FilePath);
        var changed = new FakeGenerator("ground") { Body = context => CriticalPayload.From(new FakeData { Value = context.Seed + 1 }) };

        var set = CriticalGoldenSet.Load(FilePath);
        var problems = set.Verify([changed]);
        var refusals = set.Update([changed], FilePath);

        Assert.Equal(12, problems.Count);
        Assert.All(problems, problem => Assert.Contains("output of `ground@1` changed", problem, StringComparison.Ordinal));
        Assert.All(problems, problem => Assert.Contains("bump its Generator Version and run with TOYART_UPDATE_GOLDEN=1", problem, StringComparison.Ordinal));
        Assert.Equal(12, refusals.Count);
        Assert.All(refusals, refusal => Assert.StartsWith("refusing to change the hash", refusal, StringComparison.Ordinal));
        Assert.Equal(before, File.ReadAllText(FilePath));
    }

    [Fact]
    public void AVersionBumpCopiesTheOldEntriesAndRemovesThemAndChainsAreRenumbered()
    {
        Directory.CreateDirectory(_folder);
        File.WriteAllText(FilePath, """
            {
              "description": "Test golden file.",
              "entries": [
                { "generator": "ground", "version": 1, "worldSeed": 42, "chunk": { "x": 0, "z": 0 }, "stepId": "ground", "params": {}, "earlier": [], "hash": "" },
                { "generator": "props", "version": 1, "worldSeed": 42, "chunk": { "x": 0, "z": 0 }, "stepId": "props", "params": { "size": 9 }, "earlier": [0], "hash": "" },
                { "generator": "ground", "version": 1, "worldSeed": 7, "chunk": { "x": -1, "z": 3 }, "stepId": "ground", "params": { "mode": "hilly" }, "earlier": [], "hash": "" }
              ]
            }
            """);
        var ground = new FakeGenerator("ground");
        var props = new FakeGenerator("props");
        Assert.Contains(CriticalGoldenSet.Load(FilePath).Verify([ground, props]), problem => problem.Contains("has no hash yet", StringComparison.Ordinal));
        Assert.Empty(CriticalGoldenSet.Load(FilePath).Update([ground, props], FilePath));
        Assert.Empty(CriticalGoldenSet.Load(FilePath).Verify([ground, props]));
        Assert.True(props.LastContext!.Earlier.ContainsKey("ground"));

        // ground's output changes with version 2; props@1 reads it, so props must be bumped too.
        var groundV2 = new FakeGenerator("ground", version: 2) { Body = context => CriticalPayload.From(new FakeData { Value = -1 }) };
        var stale = CriticalGoldenSet.Load(FilePath);
        Assert.Contains(stale.Verify([groundV2, props]), problem => problem.Contains("`ground@2` has no golden entries", StringComparison.Ordinal));
        Assert.Contains(stale.Verify([groundV2, props]), problem => problem.Contains("`ground@1` is no longer registered", StringComparison.Ordinal));
        Assert.Contains(stale.Update([groundV2, props], FilePath), refusal => refusal.Contains("refusing to change the hash", StringComparison.Ordinal) && refusal.Contains("props@1", StringComparison.Ordinal));

        var propsV2 = new FakeGenerator("props", version: 2);
        Assert.Empty(CriticalGoldenSet.Load(FilePath).Update([groundV2, propsV2], FilePath));

        var updated = CriticalGoldenSet.Load(FilePath);
        Assert.Equal(3, updated.Count);
        Assert.Empty(updated.Verify([groundV2, propsV2]));
        using var json = JsonDocument.Parse(File.ReadAllText(FilePath));
        var entries = json.RootElement.GetProperty("entries").EnumerateArray().ToList();
        Assert.Equal("Test golden file.", json.RootElement.GetProperty("description").GetString());
        Assert.All(entries, entry => Assert.Equal(2, entry.GetProperty("version").GetInt32()));
        var propsEntry = Assert.Single(entries, entry => entry.GetProperty("generator").GetString() == "props");
        var source = entries[propsEntry.GetProperty("earlier")[0].GetInt32()];
        Assert.Equal(("ground", 42u), (source.GetProperty("generator").GetString(), source.GetProperty("worldSeed").GetUInt32()));
        Assert.Equal(9, propsEntry.GetProperty("params").GetProperty("size").GetInt32());
    }

    [Fact]
    public void ABrokenEntryIsAProblemNotAnException()
    {
        Directory.CreateDirectory(_folder);
        File.WriteAllText(FilePath, """
            { "description": "x", "entries": [
              { "generator": "ground", "version": 1, "worldSeed": 1, "chunk": { "x": 0, "z": 0 }, "stepId": "g", "params": { "size": 0 }, "earlier": [], "hash": "" },
              { "generator": "ground", "version": 1, "worldSeed": 1, "chunk": { "x": 0, "z": 0 }, "stepId": "h", "params": {}, "earlier": [5], "hash": "" }
            ] }
            """);
        var problems = CriticalGoldenSet.Load(FilePath).Verify([new FakeGenerator("ground")]);

        Assert.Contains(problems, problem => problem.Contains("below the minimum 1", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("earlier index 5 names no other entry", StringComparison.Ordinal));
        Assert.Throws<InvalidDataException>(() =>
        {
            File.WriteAllText(FilePath, "{ \"entries\": 3 }");
            return CriticalGoldenSet.Load(FilePath);
        });
    }

    public void Dispose()
    {
        try
        {
            Directory.Delete(_folder, recursive: true);
        }
        catch (DirectoryNotFoundException)
        {
            // Nothing was written.
        }
    }
}
