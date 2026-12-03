using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Tests.Generation.Critical;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>M13 contract §11.6, §19.2 (SRV-32): a Room pins its Level Recipe at start; new Rooms read the latest one.</summary>
public sealed class ContentPinTests
{
    [Fact]
    public async Task ARecipeChangeDoesNotReachARunningRoomButANewRoomSeesIt()
    {
        var recipes = new SwitchingRecipes();
        await using var kit = new OpenWorldKit(services: (services, _) => services.AddSingleton<ICriticalRecipeSource>(recipes));
        kit.Authority.Levels.Levels["level.second"] = OpenWorldKit.Level(new OpenWorldSettings(StreamingRings.Default, null, null), "level.second");
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        var pinned = room.Pin!.Recipe;
        Assert.Same(recipes.Current, pinned);

        recipes.Current = SwitchingRecipes.Make(version: 2);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(1, 1));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any());
        var second = kit.Authority.Join("level.second").Room;

        Assert.All(kit.Provider.Requests.Where(request => request.WorldId == OpenWorldKit.World), request => Assert.Same(pinned, request.PinnedRecipe));
        Assert.Same(recipes.Current, second.Pin!.Recipe);
        Assert.NotEqual(room.Pin.RecipeRevision, second.Pin.RecipeRevision);
        Assert.Equal("r1", room.Pin.LevelRevision);
    }

    [Fact]
    public async Task GenerationRunsThePinnedRecipeInsteadOfTheCurrentDocument()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground");
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe("yard.sample", CriticalTestKit.Step("ground", "ground", parameters: """{ "size": 9 }""")));
        await using var service = CriticalTestKit.Service(database, content, [ground], CriticalTestKit.Options(cache: false));
        var pinned = new CriticalRecipeSource(content).Get("yard.sample");
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe("yard.sample", CriticalTestKit.Step("ground", "ground", parameters: """{ "size": 3 }""")), "r2");

        await service.GetAsync(CriticalTestKit.Request("yard.sample") with { PinnedRecipe = pinned }, cancellation);
        Assert.Equal(9, ground.LastContext!.Params.Integer("size"));
        await service.GetAsync(CriticalTestKit.Request("yard.sample", worldSeed: 43), cancellation);
        Assert.Equal(3, ground.LastContext!.Params.Integer("size"));
    }

    /// <summary>A Recipe source whose answer the test switches.</summary>
    private sealed class SwitchingRecipes : ICriticalRecipeSource
    {
        public CriticalRecipe Current { get; set; } = Make(version: 1);

        public static CriticalRecipe Make(int version) =>
            new("yard.sample", [new CriticalStep("terrain", "terrain", version, System.Text.Json.JsonElement.Parse("{}"))], 0);

        public bool TryGet(string name, [NotNullWhen(true)] out CriticalRecipe? recipe)
        {
            recipe = Current;
            return true;
        }

        public CriticalRecipe Get(string name) => Current;
    }
}
