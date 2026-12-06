using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Generated;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The marble Rule Handlers (Rules/CollectMarbleHandler.cs, Rules/DropMarbleHandler.cs) in a Room
/// of the playroom Level: <see cref="RoomFixture"/> joins fake Players at the Level's spawn point
/// (x 0, z 2.5), moves them with owned updates and calls the Game Actions as a client would.
/// </summary>
public sealed class MarbleRulesTests
{
    /// <summary>Marble 1 of the playroom Level lies at x 3, z 0.</summary>
    private static readonly Vector3d NextToMarble1 = new(3, 0.5, 0.5);

    private static Task<RoomFixture> StartPlayroom() => RoomFixture.StartAsync(
        new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.playroom" },
        engine => engine.AddToyGameRules());

    [Fact]
    public async Task AMarbleWithinReachGoesIntoTheInventoryAndEveryoneHearsIt()
    {
        await using var fixture = await StartPlayroom();
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");

        ada.MoveTo(NextToMarble1);
        var outcome = await fixture.CallAsync(ada, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "marble-1" });

        Assert.True(outcome.Ok);
        Assert.Equal(("marble", 1), (outcome.Result!.ItemId, outcome.Result.Count));
        Assert.Equal(1, ada.Player.Inventory.Count("marble"));
        Assert.Equal(["Ada"], ben.Events(GameProtocol.MarbleCollected).Select(collected => collected.PlayerName));
        Assert.False(fixture.Room.Entities.TryGetByStableId("marble-1", out _));
    }

    [Fact]
    public async Task AMarbleOutOfReachOrAlreadyCollectedIsRefused()
    {
        await using var fixture = await StartPlayroom();
        var ada = fixture.Join("Ada");
        var request = new CollectMarbleRequest { StableId = "marble-1" };

        var tooFar = await fixture.CallAsync(ada, GameProtocol.CollectMarble, request);
        ada.MoveTo(NextToMarble1);
        var collected = await fixture.CallAsync(ada, GameProtocol.CollectMarble, request);
        var again = await fixture.CallAsync(ada, GameProtocol.CollectMarble, request);

        Assert.Equal(GameProtocol.CollectMarbleErrors.NotInReach.Code, tooFar.Error?.Code);
        Assert.True(collected.Ok);
        Assert.Equal(GameProtocol.CollectMarbleErrors.Gone.Code, again.Error?.Code);
    }

    [Fact]
    public async Task DroppingAMarbleNeedsOneInTheInventory()
    {
        await using var fixture = await StartPlayroom();
        var ada = fixture.Join("Ada");

        var empty = await fixture.CallAsync(ada, GameProtocol.DropMarble, new DropMarbleRequest());
        ada.MoveTo(NextToMarble1);
        await fixture.CallAsync(ada, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "marble-1" });
        var dropped = await fixture.CallAsync(ada, GameProtocol.DropMarble, new DropMarbleRequest());

        Assert.Equal(GameProtocol.DropMarbleErrors.Empty.Code, empty.Error?.Code);
        Assert.True(dropped.Ok);
        Assert.Equal(0, ada.Player.Inventory.Count("marble"));
        Assert.True(fixture.Room.Entities.TryGetByStableId(dropped.Result!.StableId, out _));
    }
}
