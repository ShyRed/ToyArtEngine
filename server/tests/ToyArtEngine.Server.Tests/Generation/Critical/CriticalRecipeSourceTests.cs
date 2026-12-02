using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §5.2: Level Recipes are Project Recipes found by name, checked and cached per revision.</summary>
public sealed class CriticalRecipeSourceTests
{
    [Fact]
    public void TheAssetIdReplacesDotsWithDashes() =>
        Assert.Equal("recipe.yard-sample", CriticalRecipeSource.AssetIdOf("yard.sample"));

    [Fact]
    public void AValidRecipeListsItsCriticalStepsInOrderAndCountsTheCosmeticOnes()
    {
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe(
            "yard.sample",
            CriticalTestKit.Step("terrain", "terrain", parameters: """{ "amplitude": 6 }"""),
            CriticalTestKit.Step("grass", "decorScatter", side: "cosmetic"),
            CriticalTestKit.Step("layout", "layout", version: 2)));
        var source = new CriticalRecipeSource(content);

        Assert.True(source.TryGet("yard.sample", out var recipe));
        Assert.Equal("yard.sample", recipe.Name);
        Assert.Equal(["terrain", "layout"], recipe.CriticalSteps.Select(step => step.Id));
        Assert.Equal(2, recipe.CriticalSteps[1].GeneratorVersion);
        Assert.Equal(6, recipe.CriticalSteps[0].Params.GetProperty("amplitude").GetInt32());
        Assert.Equal(1, recipe.CosmeticSteps);
    }

    [Fact]
    public void AMissingRecipeIsTae8944()
    {
        var source = new CriticalRecipeSource(new MemoryContent());

        Assert.False(source.TryGet("yard.sample", out _));
        var error = Assert.Throws<CriticalGenerationException>(() => source.Get("yard.sample"));
        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("recipe.yard-sample", error.Message, StringComparison.Ordinal);
        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, Assert.Throws<CriticalGenerationException>(() => source.Get("Not A Name")).Code);
    }

    [Fact]
    public void WrongTypeFormatAndNameAreAllListed()
    {
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", """{ "type": "level", "formatVersion": 2, "name": "yard.other", "steps": [] }""");

        var error = Assert.Throws<CriticalGenerationException>(() => new CriticalRecipeSource(content).Get("yard.sample"));

        Assert.Contains("not \"recipe\"", error.Message, StringComparison.Ordinal);
        Assert.Contains("formatVersion 1", error.Message, StringComparison.Ordinal);
        Assert.Contains("named \"yard.other\"", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void BrokenStepsAndJsonAreProblems()
    {
        var content = new MemoryContent();
        content.Set("recipe.a-b", CriticalTestKit.Recipe("a.b", """{ "id": "t", "side": "critical", "generator": "terrain", "generatorVersion": "1" }""", CriticalTestKit.Step("t", "x")));
        content.Set("recipe.c-d", "{ not json");
        var source = new CriticalRecipeSource(content);

        var steps = Assert.Throws<CriticalGenerationException>(() => source.Get("a.b"));
        Assert.Contains("integer generatorVersion", steps.Message, StringComparison.Ordinal);
        Assert.Contains("repeats the step id \"t\"", steps.Message, StringComparison.Ordinal);
        Assert.Contains("not JSON", Assert.Throws<CriticalGenerationException>(() => source.Get("c.d")).Message, StringComparison.Ordinal);
    }

    [Fact]
    public void SeventeenCriticalStepsOrALongStepIdBreakTheWireLimitsAndAreTae8944()
    {
        var content = new MemoryContent();
        var seventeen = Enumerable.Range(0, 17).Select(index => CriticalTestKit.Step($"step{index}", "terrain"))
            .Append(CriticalTestKit.Step("grass", "decorScatter", side: "cosmetic"));
        content.Set("recipe.many-steps", CriticalTestKit.Recipe("many.steps", [.. seventeen]));
        content.Set("recipe.long-id", CriticalTestKit.Recipe(
            "long.id", CriticalTestKit.Step("boulderPlacementsAlongTheNorthEdge", "placements"), CriticalTestKit.Step("aCosmeticStepIdThatIsLongerThan32", "decorScatter", side: "cosmetic")));
        var source = new CriticalRecipeSource(content);

        var many = Assert.Throws<CriticalGenerationException>(() => source.Get("many.steps"));
        var longId = Assert.Throws<CriticalGenerationException>(() => source.Get("long.id"));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, many.Code);
        Assert.Contains("more than 16 critical steps", many.Message, StringComparison.Ordinal);
        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, longId.Code);
        Assert.Contains("\"boulderPlacementsAlongTheNorthEdge\" is longer than 32 characters", longId.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("aCosmeticStepIdThatIsLongerThan32", longId.Message, StringComparison.Ordinal); // Cosmetic ids never travel in CriticalData.
    }

    [Fact]
    public void SixteenCriticalStepsAreAllowed()
    {
        var content = new MemoryContent();
        content.Set("recipe.full-house", CriticalTestKit.Recipe("full.house", [.. Enumerable.Range(0, 16).Select(index => CriticalTestKit.Step($"step{index}", "terrain"))]));

        Assert.Equal(16, new CriticalRecipeSource(content).Get("full.house").CriticalSteps.Count);
    }

    [Fact]
    public void TheParsedRecipeIsCachedUntilItsRevisionChanges()
    {
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe("yard.sample", CriticalTestKit.Step("terrain", "terrain")), "r1");
        var source = new CriticalRecipeSource(content);

        var first = source.Get("yard.sample");
        Assert.Same(first, source.Get("yard.sample"));

        content.Set("recipe.yard-sample", CriticalTestKit.Recipe("yard.sample", CriticalTestKit.Step("ground", "terrain")), "r2");
        var second = source.Get("yard.sample");

        Assert.NotSame(first, second);
        Assert.Equal("ground", second.CriticalSteps[0].Id);
    }
}
