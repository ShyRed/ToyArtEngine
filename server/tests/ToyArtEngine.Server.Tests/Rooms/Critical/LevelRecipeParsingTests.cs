using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §5.1, §5.2: the server reads a Level's <c>settings.recipe</c> into
/// <see cref="LevelInfo.Recipe"/> with canonical override values, reports format problems, and
/// reads a live preview's setting with the same rules.
/// </summary>
public sealed class LevelRecipeParsingTests
{
    private static LevelDocumentParser Parser() => new(new NoContent());

    private static string Level(string settings) => $$"""
        {"type":"level","formatVersion":4,"id":"level.yard","chunk":{"x":1,"z":2},"componentVersions":{},
         "settings":{{settings}},"entities":[]}
        """;

    [Fact]
    public void ARecipeSettingBecomesTheLevelRecipeWithCanonicalOverrides()
    {
        var parser = Parser();
        var info = parser.ParseLevel("level.yard", new ContentDocument(
            Level("""{"recipe":{"name":"yard.sample","seed":4294967295,"overrides":{"terrain.amplitude":2.50,"layout.kit":"felt","placements.chests":true}}}"""),
            "rev-7"));

        Assert.Equal(("yard.sample", uint.MaxValue, "rev-7"), (info.Recipe!.Name, info.Recipe.Seed, info.DocumentRevision));
        Assert.Equal(new ChunkKey(1, 2), info.Chunk);
        Assert.Equal(
            [("layout.kit", "\"felt\""), ("placements.chests", "true"), ("terrain.amplitude", "2.5")],
            info.Recipe.Overrides.Select(entry => (entry.Key, entry.Value)));
        Assert.Empty(parser.Problems);
    }

    [Fact]
    public void NoRecipeOrANullRecipeBehavesAsBefore()
    {
        Assert.Null(Parser().ParseLevel("level.yard", new ContentDocument(Level("""{"recipe":null}"""), "r")).Recipe);
        Assert.Null(Parser().ParseLevel("level.yard", new ContentDocument(Level("{}"), "r")).Recipe);
    }

    [Fact]
    public void FormatProblemsAreAllReportedAndGiveNoRecipe()
    {
        var parser = Parser();
        var info = parser.ParseLevel("level.yard", new ContentDocument(
            Level("""{"recipe":{"name":"Yard","seed":-1,"overrides":{"bad key":1,"terrain.amplitude":[1,2]}}}"""),
            "r"));

        Assert.Null(info.Recipe);
        Assert.Equal(4, parser.Problems.Count);
        Assert.All(parser.Problems, problem => Assert.Equal(("level.yard", "r"), (problem.AssetId, problem.Revision)));
    }

    [Fact]
    public void APreviewSettingIsReadWithTheSameRules()
    {
        var problems = new List<string>();
        var recipe = LevelRecipeReader.FromSetting(
            new LevelRecipeSetting { Name = "yard.sample", Seed = 9, Overrides = [new CriticalOverride { Key = "terrain.amplitude", Json = "3.0" }] },
            problems);
        Assert.Equal(("yard.sample", 9u, "3"), (recipe!.Name, recipe.Seed, recipe.Overrides["terrain.amplitude"]));

        var broken = LevelRecipeReader.FromSetting(
            new LevelRecipeSetting
            {
                Name = "yard.sample",
                Overrides =
                [
                    new CriticalOverride { Key = "terrain.amplitude", Json = "1" },
                    new CriticalOverride { Key = "terrain.amplitude", Json = "2" },
                    new CriticalOverride { Key = "terrain.kind", Json = "{" },
                    new CriticalOverride { Key = "terrain.label", Json = "\"" + new string('x', 257) + "\"" },
                ],
            },
            problems);
        Assert.Null(broken);
        Assert.Equal(3, problems.Count);
    }

    private sealed class NoContent : IContentSource
    {
        public bool TryRead(string assetId, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out ContentDocument? document)
        {
            document = null;
            return false;
        }
    }
}
