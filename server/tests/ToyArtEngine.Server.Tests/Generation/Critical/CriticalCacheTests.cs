using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// M12 exit criterion 3 (contract §6.2, §18.1): the second request is served from the cache, and a
/// Generator Version bump invalidates only that Generator's rows.
/// </summary>
public sealed class CriticalCacheTests
{
    private const string RecipeName = "yard.sample";

    [Fact]
    public async Task TheSecondRequestHitsAndAVersionBumpInvalidatesOnlyItsRows()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var content = YardRecipe(groundVersion: 1);
        var ground = new FakeGenerator("ground");
        var props = new FakeGenerator("props");

        await using (var service = CriticalTestKit.Service(database, content, [ground, props]))
        {
            var first = await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
            var second = await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);

            Assert.Equal((1, 1), (ground.Calls, props.Calls));
            Assert.Equal(0, first.CacheHits);
            Assert.Equal(2, second.CacheHits);
            Assert.All(second.Outputs, output => Assert.True(output.FromCache));
            Assert.Equal(first.Outputs.Select(output => output.Payload.Hash), second.Outputs.Select(output => output.Payload.Hash));
            Assert.Equal(first.Outputs[0].Payload.As<FakeData>().Value, second.Outputs[0].Payload.As<FakeData>().Value);
        }

        // An unregistered Generator's rows are never touched by the janitor.
        var repository = new CriticalDataRepository(database.Database);
        await repository.UpsertAsync(
            new CriticalDataRow(new CriticalDataKey("level.test", new ToyArtEngine.Server.World.ChunkKey(5, 5), "old.recipe", "x"), "retired", 3, 1, "h", CriticalTestKit.FakeTag, [0x90], "p", DateTimeOffset.UnixEpoch),
            cancellation);

        // Re-register "ground" one version up with a changed output (and the Recipe with it); run the janitor.
        var groundV2 = new FakeGenerator("ground", version: 2) { Body = context => CriticalPayload.From(new FakeData { Value = -context.Seed }) };
        var propsAgain = new FakeGenerator("props");
        content = YardRecipe(groundVersion: 2);
        await using (var service = CriticalTestKit.Service(database, content, [groundV2, propsAgain]))
        {
            await service.StartAsync(cancellation);
            await service.JanitorRun;

            Assert.Equal(0, await repository.CountAsync("ground", cancellation));
            Assert.Equal(1, await repository.CountAsync("props", cancellation));
            Assert.Equal(1, await repository.CountAsync("retired", cancellation));

            var third = await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);

            Assert.Equal(1, groundV2.Calls);
            Assert.False(third.Outputs[0].FromCache);
            Assert.Equal(2, third.Outputs[0].GeneratorVersion);

            // props runs after ground and sees its output, so its input hash changed: a miss too.
            Assert.Equal(1, propsAgain.Calls);
        }
    }

    [Fact]
    public async Task AnIndependentStepStillHitsAfterAnotherGeneratorIsBumped()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("props", "props"), CriticalTestKit.Step("ground", "ground")));
        await using (var service = CriticalTestKit.Service(database, content, [new FakeGenerator("ground"), new FakeGenerator("props")]))
        {
            await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
        }

        content.Set("recipe.yard-sample", CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("props", "props"), CriticalTestKit.Step("ground", "ground", version: 2)), "r2");
        var props = new FakeGenerator("props");
        var ground = new FakeGenerator("ground", version: 2);
        await using var bumped = CriticalTestKit.Service(database, content, [ground, props]);

        var result = await bumped.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);

        Assert.Equal((0, 1), (props.Calls, ground.Calls));
        Assert.True(result.Outputs[0].FromCache);
        Assert.Equal(1, result.CacheHits);
    }

    [Fact]
    public async Task OtherSeedsParamsAndWorldsAreMissesAndCacheOffNeverStores()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("ground", "ground")));
        var ground = new FakeGenerator("ground");
        await using (var service = CriticalTestKit.Service(database, content, [ground]))
        {
            await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
            await service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 43), cancellation);
            await service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 43, overrides: new Dictionary<string, string> { ["ground.size"] = "9" }), cancellation);
            await service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 43, overrides: new Dictionary<string, string> { ["ground.size"] = "9" }), cancellation);
            await service.GetAsync(CriticalTestKit.Request(RecipeName, worldId: ""), cancellation);
        }

        Assert.Equal(4, ground.Calls);

        using var empty = CriticalTestKit.Database();
        var uncached = new FakeGenerator("ground");
        await using (var service = CriticalTestKit.Service(empty, content, [uncached], CriticalTestKit.Options(cache: false)))
        {
            await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
            await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
        }

        Assert.Equal(2, uncached.Calls);
        Assert.Equal(0, await new CriticalDataRepository(empty.Database).CountAsync(null, cancellation));
    }

    private static MemoryContent YardRecipe(int groundVersion)
    {
        var content = new MemoryContent();
        content.Set(
            "recipe.yard-sample",
            CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("ground", "ground", version: groundVersion), CriticalTestKit.Step("props", "props")),
            "v" + groundVersion);
        return content;
    }
}
