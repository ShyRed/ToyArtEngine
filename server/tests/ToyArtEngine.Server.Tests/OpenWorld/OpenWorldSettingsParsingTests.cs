using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld;

/// <summary>
/// M13 contract §4: the server reads a Level's <c>settings.openWorld</c> into
/// <see cref="LevelInfo.OpenWorld"/> with defaults, and a malformed setting gives no Open World and
/// one problem per finding, each with its field path.
/// </summary>
public sealed class OpenWorldSettingsParsingTests
{
    private const string Recipe = "\"recipe\":{\"name\":\"openworld.sample\",\"seed\":13,\"overrides\":{}}";

    private static LevelDocumentParser Parser() => new(new NoContent());

    private static string Level(string settings, string chunk = """{"x":0,"z":0}""") => $$"""
        {"type":"level","formatVersion":5,"id":"level.open-world","chunk":{{chunk}},"componentVersions":{},
         "settings":{{settings}},"entities":[]}
        """;

    private static LevelInfo Parse(LevelDocumentParser parser, string settings, string chunk = """{"x":0,"z":0}""") =>
        parser.ParseLevel("level.open-world", new ContentDocument(Level(settings, chunk), "r1"));

    [Fact]
    public void APlainLevelHasNoOpenWorld()
    {
        var parser = Parser();
        Assert.Null(Parse(parser, "{" + Recipe + "}").OpenWorld);
        Assert.Null(Parse(parser, "{" + Recipe + ""","openWorld":null}""").OpenWorld);
        Assert.Empty(parser.Problems);
    }

    [Fact]
    public void AnEmptySettingTakesTheDefaults()
    {
        var parser = Parser();
        var info = Parse(parser, "{" + Recipe + ""","openWorld":{}}""");

        Assert.Equal(new OpenWorldSettings(StreamingRings.Default, null, null), info.OpenWorld);
        Assert.Empty(info.OpenWorldProblems);
        Assert.Empty(parser.Problems);
    }

    [Fact]
    public void RingsBoundsAndSeaLevelReadAsWritten()
    {
        var info = Parse(
            Parser(),
            "{" + Recipe + ""","openWorld":{"rings":{"simulate":0,"render":2,"lowDetail":4},"bounds":{"minX":-2,"minZ":-3,"maxX":2,"maxZ":3},"seaLevel":-1.5}}""",
            """{"x":1,"z":-1}""");

        Assert.Equal(new OpenWorldSettings(new StreamingRings(0, 2, 4), new ChunkBounds(-2, -3, 2, 3), -1.5), info.OpenWorld);
    }

    [Fact]
    public void EveryProblemIsReportedWithItsPathAndGivesNoOpenWorld()
    {
        var parser = Parser();
        var info = Parse(
            parser,
            """{"openWorld":{"rings":{"simulate":4,"render":2,"lowDetail":17},"bounds":{"minX":3,"minZ":3,"maxX":5,"maxZ":5},"seaLevel":"low","extra":1}}""");

        Assert.Null(info.OpenWorld);
        Assert.Equal(
            [
                "chunk",
                "settings.openWorld.extra",
                "settings.openWorld.rings",
                "settings.openWorld.rings.lowDetail",
                "settings.openWorld.seaLevel",
                "settings.recipe",
            ],
            info.OpenWorldProblems.Select(problem => problem[..problem.IndexOf(':', StringComparison.Ordinal)]).Order(StringComparer.Ordinal));
        Assert.Equal(info.OpenWorldProblems.Count, parser.Problems.Count);
    }

    [Fact]
    public void BoundsWithMinAboveMaxAreAProblem()
    {
        var info = Parse(Parser(), "{" + Recipe + ""","openWorld":{"bounds":{"minX":2,"minZ":0,"maxX":1,"maxZ":0}}}""");

        Assert.Null(info.OpenWorld);
        Assert.Single(info.OpenWorldProblems, problem => problem.StartsWith("settings.openWorld.bounds:", StringComparison.Ordinal));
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
