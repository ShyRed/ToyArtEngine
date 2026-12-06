using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// Building in the meadow (Rules/ToyGameRules.cs): the built-in <c>BuildPlace</c> checks the edit
/// permission before anything else and charges the Prefab's <c>AddBuildable</c> cost in wood.
/// </summary>
public sealed class BuildTests
{
    [Fact]
    public async Task WithoutEditPermissionNothingIsBuiltAndNoWoodIsSpent()
    {
        await using var fixture = await Meadow.StartAsync(options => options.OpenWorld.EditPermission = "None");
        var ada = fixture.Join("Ada");
        Meadow.WaitForTheCamp(fixture);
        await Meadow.GatherWoodAsync(fixture, ada, 2);

        var built = await fixture.CallAsync(ada, EngineActions.BuildPlace, PlaceNextTo(ada, ToyGameRules.Crate.Prefab));

        Assert.Equal(ToyArtErrorCodes.EditNotAllowed, built.Error?.Code);
        Assert.Equal(2, ada.Player.Inventory.Count(ToyGameRules.Wood));
    }

    [Fact]
    public async Task BuildingAPrefabCostsItsWood()
    {
        await using var fixture = await Meadow.StartAsync();
        var ada = fixture.Join("Ada");
        Meadow.WaitForTheCamp(fixture);
        await Meadow.GatherWoodAsync(fixture, ada, 4);

        var crate = await fixture.CallAsync(ada, EngineActions.BuildPlace, PlaceNextTo(ada, ToyGameRules.Crate.Prefab));
        var barrel = await fixture.CallAsync(ada, EngineActions.BuildPlace, PlaceNextTo(ada, ToyGameRules.Barrel.Prefab));

        Assert.True(crate.Ok, crate.Error?.Code);
        Assert.NotEmpty(crate.Result!.StableId); // The crate's Edit Layer op, kept with the Game World.
        Assert.Equal(ToyArtErrorCodes.InventoryNotEnough, barrel.Error?.Code); // 4 − 2 = 2 wood left; a barrel costs 3.
        Assert.Equal(4 - ToyGameRules.Crate.Wood, ada.Player.Inventory.Count(ToyGameRules.Wood));
    }

    /// <summary>A <c>BuildPlace</c> of <paramref name="prefab"/> 1 m east of the Player Character, as Build Mode sends it.</summary>
    private static BuildPlaceRequest PlaceNextTo(FixturePlayer player, string prefab)
    {
        var at = player.Player.CharacterPosition!.Value;
        return new BuildPlaceRequest
        {
            Prefab = prefab,
            XMm = (int)Math.Round((at.X + 1) * 1000),
            YMm = (int)Math.Round(at.Y * 1000),
            ZMm = (int)Math.Round(at.Z * 1000),
        };
    }
}
