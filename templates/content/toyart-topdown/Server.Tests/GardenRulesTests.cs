using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Generated;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The garden's server rules in a Room of <c>level.garden</c>: the Gameplay Kit's built-in
/// <c>ChooseDialogue</c> and <c>PickUp</c>, which read the dialogue, the key and the flowers from
/// <c>client/content/</c>, and the Game's own <c>OpenGate</c> (Rules/OpenGateHandler.cs).
/// <see cref="RoomFixture"/> joins fake Players at the Level's spawn point (x 32, z 33), moves them
/// with owned updates (<see cref="WalkTo"/>) and calls the Game Actions as a client would.
/// </summary>
public sealed class GardenRulesTests
{
    /// <summary>The key lies in the shed at x 36.5, z 26.5.</summary>
    private static readonly Vector3d OnTheKey = new(36.5, 0.5, 26.5);

    /// <summary>The gardener starts in the shed at x 42, z 23.</summary>
    private static readonly Vector3d NextToTheGardener = new(41, 0.5, 23.5);

    private static Task<RoomFixture> StartGarden() => RoomFixture.StartAsync(
        new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.garden" },
        engine => engine.AddToyGameRules());

    /// <summary>
    /// Walks <paramref name="player"/> to <paramref name="target"/> in 2 m steps half a second apart,
    /// like a client would: the server refuses an owned update that moves faster than a Character can
    /// (its speed check), so one big <see cref="FixturePlayer.MoveTo"/> would be corrected.
    /// </summary>
    private static void WalkTo(RoomFixture fixture, FixturePlayer player, Vector3d target)
    {
        var from = player.Player.CharacterPosition!.Value;
        var steps = Math.Max(1, (int)Math.Ceiling(from.DistanceTo(target) / 2));
        for (var step = 1; step <= steps; step++)
        {
            var t = (double)step / steps;
            fixture.Advance(TimeSpan.FromMilliseconds(500));
            player.MoveTo(new Vector3d(from.X + ((target.X - from.X) * t), target.Y, from.Z + ((target.Z - from.Z) * t)));
        }
    }

    private static uint NetIdOf(RoomFixture fixture, string stableId)
    {
        Assert.True(fixture.Room.Entities.TryGetByStableId(stableId, out var entity), stableId);
        return entity.NetId;
    }

    [Fact]
    public async Task HelpingTheGardenerSetsTheWorldFlagAndTheOtherPlayerHearsIt()
    {
        await using var fixture = await StartGarden();
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");

        WalkTo(fixture, ada, NextToTheGardener);
        var outcome = await fixture.CallAsync(ada, EngineActions.ChooseDialogue, new ChooseDialogueRequest
        {
            Dialogue = "dialogue.gardener",
            Node = "hello",
            Choice = "help",
            SpeakerNetId = NetIdOf(fixture, "gardener"),
        });
        fixture.Tick();

        Assert.True(outcome.Ok, outcome.Error?.Code);
        Assert.Equal("thanks", outcome.Result!.Next);
        Assert.Equal(1, fixture.Room.Flags.Get("metGardener"));
        Assert.Contains(
            ben.Events(EngineActions.FlagsChanged),
            changed => !changed.Full && changed.Flags.Any(flag => flag is { Name: "metGardener", Value: 1 }));
    }

    [Fact]
    public async Task TheKeyIsRefusedOutOfReachAndOnceGoneButPickedUpWithinReach()
    {
        await using var fixture = await StartGarden();
        var ada = fixture.Join("Ada");
        var request = new PickUpRequest { NetId = NetIdOf(fixture, "key") };

        var tooFar = await fixture.CallAsync(ada, EngineActions.PickUp, request);
        WalkTo(fixture, ada, OnTheKey);
        var pickedUp = await fixture.CallAsync(ada, EngineActions.PickUp, request);
        var again = await fixture.CallAsync(ada, EngineActions.PickUp, request);

        Assert.Equal(EngineActions.PickUpErrors.TooFar.Code, tooFar.Error?.Code);
        Assert.True(pickedUp.Ok, pickedUp.Error?.Code);
        Assert.Equal(("key", 1), (pickedUp.Result!.ItemId, pickedUp.Result.Count));
        Assert.Equal(1, ada.Player.Inventory.Count("key"));
        Assert.Equal(EngineActions.PickUpErrors.Gone.Code, again.Error?.Code);
    }

    [Fact]
    public async Task TheGateOpensOnlyWithTheKeyAndStaysOpen()
    {
        await using var fixture = await StartGarden();
        var ada = fixture.Join("Ada");

        var locked = await fixture.CallAsync(ada, GameProtocol.OpenGate, new OpenGateRequest());
        WalkTo(fixture, ada, OnTheKey);
        await fixture.CallAsync(ada, EngineActions.PickUp, new PickUpRequest { NetId = NetIdOf(fixture, "key") });
        var opened = await fixture.CallAsync(ada, GameProtocol.OpenGate, new OpenGateRequest());
        var again = await fixture.CallAsync(ada, GameProtocol.OpenGate, new OpenGateRequest());

        Assert.Equal(GameProtocol.OpenGateErrors.NeedKey.Code, locked.Error?.Code);
        Assert.True(opened.Ok, opened.Error?.Code);
        Assert.False(opened.Result!.AlreadyOpen);
        Assert.True(again.Result!.AlreadyOpen);
        Assert.Equal(1, fixture.Room.Flags.Get(OpenGateHandler.GateFlag));
    }
}
