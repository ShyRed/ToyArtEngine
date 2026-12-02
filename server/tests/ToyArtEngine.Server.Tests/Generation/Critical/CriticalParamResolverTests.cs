using System.Text.Json;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §5.3: defaults ← step params ← overrides, seeded ranges, validation with every problem.</summary>
public sealed class CriticalParamResolverTests
{
    private static readonly Dictionary<string, string> NoOverrides = new(StringComparer.Ordinal);

    [Fact]
    public void DefaultsStepParamsAndOverridesLayerInThatOrder()
    {
        var problems = new List<string>();
        var overrides = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["ground.mode"] = "\"hilly\"",
            ["other.size"] = "99999", // another step's override is not this step's business
        };

        var resolved = Resolve("""{ "size": 7, "mode": "flat" }""", overrides, problems);

        Assert.Empty(problems);
        Assert.NotNull(resolved);
        Assert.Equal(7, resolved.Integer("size"));
        Assert.Equal(1500, resolved.Scaled("height", 1000));
        Assert.Equal("hilly", resolved.String("mode"));
        Assert.Equal("""{"height":1.5,"mode":"hilly","size":7}""", resolved.Canonical);
    }

    [Fact]
    public void RangesAreSampledWithTheParamSeedOfTheStep()
    {
        var problems = new List<string>();
        var first = Resolve("""{ "size": [10, 20], "height": [2, 3] }""", NoOverrides, problems);
        var again = Resolve("""{ "size": [10, 20], "height": [2, 3] }""", NoOverrides, problems);

        Assert.Empty(problems);
        Assert.NotNull(first);
        Assert.NotNull(again);
        Assert.Equal(first.Canonical, again.Canonical);
        var expectedSize = new SeededRandom(SeedHierarchy.ParamSeed(StepSeed, "size")).Int(10, 20);
        var expectedHeight = Math.Round(new SeededRandom(SeedHierarchy.ParamSeed(StepSeed, "height")).Range(2, 3) * 1e6, MidpointRounding.ToEven) / 1e6;
        Assert.Equal(expectedSize, first.Integer("size"));
        Assert.Equal(expectedHeight, first.Json("height").GetDouble());
        Assert.InRange(first.Json("height").GetDouble(), 2, 3);
    }

    [Fact]
    public void EveryProblemIsReportedAtOnceWithHints()
    {
        var problems = new List<string>();
        var overrides = new Dictionary<string, string>(StringComparer.Ordinal) { ["ground.hieght"] = "2" };

        var resolved = Resolve("""{ "sise": 3, "size": 500, "mode": "hily" }""", overrides, problems);

        Assert.Null(resolved);
        Assert.Contains(problems, problem => problem.Contains("no param \"sise\" (did you mean \"size\"?)", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("override \"ground.hieght\"", StringComparison.Ordinal) && problem.Contains("did you mean \"height\"", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("500 is above the maximum 100", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("\"hily\" is not one of flat, hilly", StringComparison.Ordinal));
        Assert.Equal(4, problems.Count);
    }

    [Theory]
    [InlineData("""{ "size": 2.5 }""", "must be an integer")]
    [InlineData("""{ "size": "4" }""", "must be an integer")]
    [InlineData("""{ "height": -1 }""", "below the minimum 0")]
    [InlineData("""{ "height": true }""", "must be a finite number")]
    [InlineData("""{ "size": [5, 1] }""", "range min 5 is greater than max 1")]
    [InlineData("""{ "size": [0, 5] }""", "leaves the bounds")]
    [InlineData("""{ "size": [1.5, 5] }""", "needs two integers")]
    [InlineData("""{ "height": [1, 2, 3] }""", "[min, max] pair")]
    [InlineData("""{ "mode": 3 }""", "must be a string")]
    public void InvalidValuesAreRefused(string stepParams, string expected)
    {
        var problems = new List<string>();

        Assert.Null(Resolve(stepParams, NoOverrides, problems));
        Assert.Contains(problems, problem => problem.Contains(expected, StringComparison.Ordinal));
    }

    [Fact]
    public void IntegralNumbersAreIntegersAndStringsJsonAndBooleansAreChecked()
    {
        var generator = new KindsGenerator();
        var problems = new List<string>();
        var ok = CriticalParamResolver.Resolve(generator, "s", 1, Parse("""{ "count": 4.0, "data": { "b": 1, "a": [1, 2] } }"""), NoOverrides, problems);

        Assert.Empty(problems);
        Assert.NotNull(ok);
        Assert.Equal(4, ok.Integer("count"));
        Assert.True(ok.Boolean("on"));
        Assert.Equal("""{"count":4,"data":{"a":[1,2],"b":1},"label":"x","on":true}""", ok.Canonical);

        var tooLong = new string('x', 257);
        var bigJson = "[" + string.Join(",", Enumerable.Repeat("12345678", 2000)) + "]";
        CriticalParamResolver.Resolve(generator, "s", 1, Parse($$"""{ "label": "{{tooLong}}", "data": {{bigJson}}, "on": 1 }"""), NoOverrides, problems);
        Assert.Contains(problems, problem => problem.Contains("longer than 256 characters", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("larger than 16384 bytes", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("must be true or false", StringComparison.Ordinal));
    }

    private const uint StepSeed = 123_456;

    private static CriticalParams? Resolve(string stepParams, IReadOnlyDictionary<string, string> overrides, List<string> problems) =>
        CriticalParamResolver.Resolve(new FakeGenerator("fake"), "ground", StepSeed, Parse(stepParams), overrides, problems);

    private static JsonElement Parse(string json) => CanonicalJsonText.Parse(json);

    private sealed class KindsGenerator() : FakeGenerator("kinds")
    {
        public override IReadOnlyList<CriticalParamSpec> Params { get; } =
        [
            new("count", CriticalParamKind.Integer, "Count.", JsonValueText.Of(1)),
            new("on", CriticalParamKind.Boolean, "On.", JsonValueText.Of(true)),
            new("label", CriticalParamKind.String, "Label.", JsonValueText.Of("x")),
            new("data", CriticalParamKind.Json, "Data.", new JsonValueText("null")),
        ];
    }
}
