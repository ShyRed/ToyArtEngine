namespace ToyArtEngine.Server.Tests.Testing;

/// <summary>
/// A Content Folder in a temp directory for <c>RoomFixture</c> tests (files mode: every document is
/// found by its <c>id</c>): a yard Level with a spawn point and a delegated NPC, a plain meadow Level
/// with its own spawn point, a Level with a Level Recipe, and that Recipe (terrain, layout,
/// placements, walkable), and a Level with a transferable crate next to its spawn point.
/// </summary>
internal sealed class FixtureContent : IDisposable
{
    /// <summary>The Level with a spawn point at (5, 0, 7) and the delegated NPC <c>npc</c> at (3, 0, 3).</summary>
    public const string Yard = "level.fixture-yard";

    /// <summary>A Level with only a spawn point at (-4, 0, 9).</summary>
    public const string Meadow = "level.fixture-meadow";

    /// <summary>The Level whose Level Recipe is <see cref="RecipeName"/>.</summary>
    public const string Generated = "level.fixture-generated";

    /// <summary>A Level with a spawn point at (5, 0, 7) and the transferable crate <c>crate</c> at (6, 0, 7).</summary>
    public const string Crates = "level.fixture-crates";

    /// <summary>The Level Recipe's name.</summary>
    public const string RecipeName = "fixture.paths";

    private const string YardLevel = """
        {"type":"level","formatVersion":3,"id":"level.fixture-yard","componentVersions":{},"entities":[
          {"id":"spawn","spawnPoint":{},"transform":{"position":{"x":5,"y":0,"z":7}}},
          {"id":"npc","networked":{"simulation":"delegated","transferable":false},"transform":{"position":{"x":3,"y":0,"z":3}}}
        ]}
        """;

    private const string MeadowLevel = """
        {"type":"level","formatVersion":3,"id":"level.fixture-meadow","componentVersions":{},"entities":[
          {"id":"spawn","spawnPoint":{},"transform":{"position":{"x":-4,"y":0,"z":9}}}
        ]}
        """;

    private const string CratesLevel = """
        {"type":"level","formatVersion":3,"id":"level.fixture-crates","componentVersions":{},"entities":[
          {"id":"spawn","spawnPoint":{},"transform":{"position":{"x":5,"y":0,"z":7}}},
          {"id":"crate","networked":{"simulation":"server","transferable":true},"transform":{"position":{"x":6,"y":0,"z":7}}}
        ]}
        """;

    private const string GeneratedLevel = """
        {"type":"level","formatVersion":3,"id":"level.fixture-generated","componentVersions":{},
         "settings":{"recipe":{"name":"fixture.paths","seed":42,"overrides":{}}},
         "entities":[{"id":"spawn","spawnPoint":{},"transform":{"position":{"x":32,"y":0,"z":32}}}]}
        """;

    private const string Recipe = """
        {
          "type": "recipe", "formatVersion": 1, "id": "recipe.fixture-paths", "name": "fixture.paths",
          "doc": "Walkable paths for the RoomFixture tests.", "tags": [], "generator": null, "generatorVersion": null,
          "extends": null, "seed": 7, "params": {},
          "steps": [
            { "id": "layout", "side": "critical", "generator": "layout", "generatorVersion": 1, "params": {} },
            { "id": "terrain", "side": "critical", "generator": "terrain", "generatorVersion": 1, "params": { "flatten": "layout" } },
            { "id": "placements", "side": "critical", "generator": "placements", "generatorVersion": 1, "params": { "ground": "terrain", "layout": "layout" } },
            { "id": "paths", "side": "critical", "generator": "walkable", "generatorVersion": 1, "params": {} }
          ]
        }
        """;

    /// <summary>Recipes are Assets, not documents: the server finds them through the Content Folder's manifest.</summary>
    private const string Manifest = """
        { "assets": { "recipe.fixture-paths": { "file": "recipes/fixture-paths.recipe.json" } } }
        """;

    /// <summary>Writes the documents.</summary>
    public FixtureContent()
    {
        Root = Path.Combine(Path.GetTempPath(), "toyart-tests", "fixture-content-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(Root, "levels"));
        Directory.CreateDirectory(Path.Combine(Root, "recipes"));
        File.WriteAllText(Path.Combine(Root, "levels", "fixture-yard.level.json"), YardLevel);
        File.WriteAllText(Path.Combine(Root, "levels", "fixture-meadow.level.json"), MeadowLevel);
        File.WriteAllText(Path.Combine(Root, "levels", "fixture-generated.level.json"), GeneratedLevel);
        File.WriteAllText(Path.Combine(Root, "levels", "fixture-crates.level.json"), CratesLevel);
        File.WriteAllText(Path.Combine(Root, "recipes", "fixture-paths.recipe.json"), Recipe);
        File.WriteAllText(Path.Combine(Root, "assets.manifest.json"), Manifest);
    }

    /// <summary>The Content Folder.</summary>
    public string Root { get; }

    /// <inheritdoc/>
    public void Dispose()
    {
        try
        {
            Directory.Delete(Root, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
    }
}
