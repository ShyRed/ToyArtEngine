namespace ToyArtEngine.Server.Bench;

/// <summary>
/// The benches' own Content Folder in a temp directory (files mode): an Open World Level whose Level
/// Recipe runs the four built-in Critical Generators <c>layout@1</c>, <c>terrain@1</c>,
/// <c>placements@1</c> and <c>walkable@1</c>, with its spawn point in the middle of Chunk (0, 0).
/// </summary>
internal sealed class BenchContent : IDisposable
{
    /// <summary>The Open World Level.</summary>
    public const string World = "level.bench-world";

    /// <summary>The Level Recipe's name.</summary>
    public const string RecipeName = "bench.world";

    private const string WorldLevel = """
        {"type":"level","formatVersion":3,"id":"level.bench-world","componentVersions":{},
         "settings":{"openWorld":{},"recipe":{"name":"bench.world","seed":42,"overrides":{}}},
         "entities":[{"id":"spawn","spawnPoint":{},"transform":{"position":{"x":32,"y":0,"z":32}}}]}
        """;

    private const string Recipe = """
        {
          "type": "recipe", "formatVersion": 1, "id": "recipe.bench-world", "name": "bench.world",
          "doc": "The server benchmarks' Open World: paths, terrain, placements and a Nav Map.", "tags": [],
          "generator": null, "generatorVersion": null, "extends": null, "seed": 7, "params": {},
          "steps": [
            { "id": "layout", "side": "critical", "generator": "layout", "generatorVersion": 1, "params": {} },
            { "id": "terrain", "side": "critical", "generator": "terrain", "generatorVersion": 1, "params": { "flatten": "layout" } },
            { "id": "placements", "side": "critical", "generator": "placements", "generatorVersion": 1, "params": { "ground": "terrain", "layout": "layout" } },
            { "id": "paths", "side": "critical", "generator": "walkable", "generatorVersion": 1, "params": {} }
          ]
        }
        """;

    /// <summary>Recipes are Assets: the server finds them through the Content Folder's manifest.</summary>
    private const string Manifest = """
        { "assets": { "recipe.bench-world": { "file": "recipes/bench-world.recipe.json" } } }
        """;

    /// <summary>Writes the documents.</summary>
    public BenchContent()
    {
        Root = Path.Combine(Path.GetTempPath(), "toyart-bench", "content-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(Root, "levels"));
        Directory.CreateDirectory(Path.Combine(Root, "recipes"));
        File.WriteAllText(Path.Combine(Root, "levels", "bench-world.level.json"), WorldLevel);
        File.WriteAllText(Path.Combine(Root, "recipes", "bench-world.recipe.json"), Recipe);
        File.WriteAllText(Path.Combine(Root, "assets.manifest.json"), Manifest);
    }

    /// <summary>The Content Folder (absolute).</summary>
    public string Root { get; }

    /// <inheritdoc/>
    public void Dispose()
    {
        try
        {
            Directory.Delete(Root, recursive: true);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // A temp folder left behind is harmless.
        }
    }
}
