using System.Globalization;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>A run the update mode adds to the golden file for a Generator version without entries.</summary>
/// <param name="Key">The case's name, referenced by later cases.</param>
/// <param name="Generator">The Generator name.</param>
/// <param name="WorldSeed">The world seed.</param>
/// <param name="Chunk">The Chunk.</param>
/// <param name="StepId">The step id.</param>
/// <param name="ParamsJson">Params over the defaults.</param>
/// <param name="Earlier">Keys of the cases whose outputs feed this one.</param>
internal sealed record GoldenCase(string Key, string Generator, uint WorldSeed, ChunkKey Chunk, string StepId, string ParamsJson, string[] Earlier);

/// <summary>
/// The golden runs of the built-in Generators (M12 contract §9.1): seeds 0, 1, 42 and 4294967295,
/// Chunks (0, 0), (−1, 3) and (33554431, −33554431), default and non-default params, and chained
/// placements on terrain and layout outputs.
/// </summary>
internal static class CriticalGoldenCases
{
    private static readonly ChunkKey Origin = new(0, 0);
    private static readonly ChunkKey Near = new(-1, 3);
    private static readonly ChunkKey Far = new(33554431, -33554431);

    private const string Objects = """
        [
          { "type": "tree", "recipe": "tree.round-oak", "count": [8, 14], "proxy": { "kind": "capsule", "radius": 0.35, "height": 3 }, "spacing": 2.5, "where": "outside" },
          { "type": "rock", "recipe": "rock.boulder", "count": 6, "proxy": { "kind": "sphere", "radius": 0.6 }, "spacing": 2 },
          { "type": "chest", "count": 3, "proxy": { "kind": "box", "size": [0.8, 0.6, 0.5] }, "spacing": 3, "where": "rooms", "loot": "loot.chest" },
          { "type": "resource.ore", "count": [2, 5], "proxy": { "kind": "none" }, "spacing": 1, "where": "corridors" }
        ]
        """;

    private const string OpenObjects = """
        [
          { "type": "tree", "recipe": "tree.cone-fir", "count": [20, 40], "proxy": { "kind": "capsule", "radius": 0.4, "height": 4 }, "spacing": 3 },
          { "type": "rock", "recipe": "rock.pebble-cluster", "count": 12, "proxy": { "kind": "box", "size": [1, 0.5, 1.5] }, "spacing": 1.5, "where": "outside" }
        ]
        """;

    /// <summary>Every case, in the order the update mode adds them.</summary>
    public static IReadOnlyList<GoldenCase> All { get; } =
    [
        new("terrain.default.0", "terrain", 0, Origin, "terrain", "{}", []),
        new("terrain.default.1", "terrain", 1, Near, "terrain", "{}", []),
        new("terrain.amplitude.42", "terrain", 42, Origin, "terrain", """{ "amplitude": 6 }""", []),
        new("terrain.default.max", "terrain", 4294967295, Far, "terrain", "{}", []),
        new("terrain.rough.42", "terrain", 42, Near, "terrain", """{ "samples": 33, "octaves": 5, "roughness": 0.7, "sandBelow": 1, "rockSlope": 20 }""", []),
        new("terrain.fine.max", "terrain", 4294967295, Origin, "terrain", """{ "samples": 129, "baseHeight": -3.5, "featureSize": 8, "amplitude": 12.25 }""", []),
        new("layout.default.0", "layout", 0, Origin, "layout", "{}", []),
        new("layout.default.1", "layout", 1, Near, "layout", "{}", []),
        new("layout.default.42", "layout", 42, Origin, "layout", "{}", []),
        new("layout.default.max", "layout", 4294967295, Far, "layout", "{}", []),
        new("layout.wide.42", "layout", 42, Near, "layout", """{ "columns": 32, "rows": 20, "cellSize": 1.5, "roomCount": 10, "loops": 3, "corridorWidth": 2 }""", []),
        new("layout.coarse.1", "layout", 1, Origin, "layout", """{ "columns": 8, "rows": 8, "cellSize": 8, "roomCount": 2, "roomMin": 2, "roomMax": 3, "corridorWidth": 3, "floorHeight": 1.25, "wallHeight": 3, "floorKit": "kit.wood-floor", "wallKit": "kit.stone-wall" }""", []),
        new("terrain.flatten.42", "terrain", 42, Origin, "terrain", """{ "flatten": "layout", "flattenBlend": 4, "amplitude": 6 }""", ["layout.default.42"]),
        new("placements.default.0", "placements", 0, Origin, "placements", "{}", []),
        new("placements.open.1", "placements", 1, Near, "placements", Params("objects", OpenObjects), []),
        new("placements.layout.42", "placements", 42, Origin, "placements", Params("objects", Objects, """ "ground": "terrain", "layout": "layout" """), ["terrain.amplitude.42", "layout.default.42"]),
        new("placements.ground.max", "placements", 4294967295, Far, "placements", Params("objects", OpenObjects, """ "ground": "terrain", "margin": 4 """), ["terrain.default.max"]),
        new("placements.flattened.42", "placements", 42, Origin, "placements", Params("objects", Objects, """ "ground": "terrain", "layout": "layout", "spawns": 8 """), ["terrain.flatten.42", "layout.default.42"]),
        new("placements.rooms.1", "placements", 1, Near, "placements", Params("objects", Objects, """ "layout": "layout", "spawns": 16 """), ["layout.default.1"]),
    ];

    /// <summary>
    /// Update mode: drops entries of unregistered versions (and entries that read them), refuses a
    /// changed hash of an existing entry, and adds the cases of every registered version without entries.
    /// </summary>
    /// <returns>The new entries and the refusals (the file must not be written when there are any).</returns>
    public static (List<GoldenEntry> Entries, List<string> Refusals) Update(List<GoldenEntry> existing, IReadOnlyList<ICriticalGenerator> generators)
    {
        var byName = generators.ToDictionary(generator => generator.Name, StringComparer.Ordinal);
        var entries = new List<GoldenEntry>();
        var moved = new Dictionary<int, int>();
        for (var index = 0; index < existing.Count; index++)
        {
            var entry = existing[index];
            var registered = byName.TryGetValue(entry.Generator, out var generator) && generator.Version == entry.Version;
            if (registered && entry.Earlier.All(moved.ContainsKey))
            {
                moved[index] = entries.Count;
                entries.Add(entry with { Earlier = [.. entry.Earlier.Select(input => moved[input])] });
            }
        }

        var refusals = new List<string>();
        var memo = new Dictionary<int, CriticalPayload>();
        for (var index = 0; index < entries.Count; index++)
        {
            if (CriticalGoldenFile.Compute(entries, index, byName, memo).Hash != entries[index].Hash)
            {
                refusals.Add(string.Create(CultureInfo.InvariantCulture, $"entry {index}: output of {entries[index].Generator}@{entries[index].Version} changed; the update refuses to rewrite an existing hash: bump its Generator Version"));
            }
        }

        var missing = generators.Where(generator => !entries.Exists(entry => entry.Generator == generator.Name && entry.Version == generator.Version)).ToList();
        foreach (var goldenCase in All.Where(goldenCase => missing.Exists(generator => generator.Name == goldenCase.Generator)))
        {
            Ensure(goldenCase, entries, byName, memo);
        }

        return (entries, refusals);
    }

    /// <summary>The index of a case's entry, adding it (and the cases it reads) when absent.</summary>
    private static int Ensure(GoldenCase goldenCase, List<GoldenEntry> entries, Dictionary<string, ICriticalGenerator> byName, Dictionary<int, CriticalPayload> memo)
    {
        var inputs = goldenCase.Earlier.Select(key => Ensure(All.Single(other => other.Key == key), entries, byName, memo)).ToArray();
        var entry = new GoldenEntry(
            goldenCase.Generator, byName[goldenCase.Generator].Version, goldenCase.WorldSeed, goldenCase.Chunk, goldenCase.StepId,
            goldenCase.ParamsJson, inputs, "", 0);
        var found = entries.FindIndex(existing => existing.SameRun(entry) && existing.Earlier.SequenceEqual(inputs));
        if (found >= 0)
        {
            return found;
        }

        entries.Add(entry);
        var payload = CriticalGoldenFile.Compute(entries, entries.Count - 1, byName, memo);
        entries[^1] = entry with { Hash = payload.Hash, Bytes = payload.Bytes.Length };
        return entries.Count - 1;
    }

    private static string Params(string name, string json, string more = "") =>
        "{ \"" + name + "\": " + json + (more.Length > 0 ? ", " + more : "") + " }";
}
