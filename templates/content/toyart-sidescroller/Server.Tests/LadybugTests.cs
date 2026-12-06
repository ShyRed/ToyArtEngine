using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The ladybugs in a Room of Meadow 1: <see cref="RoomFixture"/> joins fake Players at the Level's
/// spawn point and runs the engine's own rules, so ownership, delegation and the built-in
/// <c>Defeat</c> behave exactly as on the Game server. A ladybug is <c>networked</c> with
/// <c>simulation: "delegated"</c> (<c>client/content/prefabs/ladybug.prefab.json</c>).
/// </summary>
public sealed class LadybugTests
{
    private static Task<RoomFixture> StartMeadow(string level = "level.meadow-1") => RoomFixture.StartAsync(
        new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = level },
        engine => engine.AddToyGameRules());

    private static uint NetIdOf(RoomFixture fixture, string stableId)
    {
        Assert.True(fixture.Room.Entities.TryGetByStableId(stableId, out var entity), $"{stableId} is in the Room");
        return entity.NetId;
    }

    [Fact]
    public async Task ALadybugGetsADelegatedOwnerAndIsHandedOverOnDisconnect()
    {
        await using var fixture = await StartMeadow();
        var ada = fixture.Join("Ada", rttMs: 40);
        var ben = fixture.Join("Ben", rttMs: 60);
        fixture.Tick();
        var ladybug = NetIdOf(fixture, "ladybug-1");

        var owner = ada.Owns(ladybug) ? ada : ben;
        var other = owner == ada ? ben : ada;
        Assert.True(owner.Owns(ladybug), "one of the two Players simulates the ladybug");
        Assert.False(other.Owns(ladybug));

        fixture.Disconnect(owner);

        Assert.True(other.Owns(ladybug), "the remaining Player takes the ladybug over");
    }

    [Fact]
    public async Task OnlyTheOwnerMayDefeatALadybug()
    {
        await using var fixture = await StartMeadow();
        var ada = fixture.Join("Ada", rttMs: 40);
        var ben = fixture.Join("Ben", rttMs: 60);
        fixture.Tick();
        var ladybug = NetIdOf(fixture, "ladybug-1");
        var owner = ada.Owns(ladybug) ? ada : ben;
        var other = owner == ada ? ben : ada;
        var request = new DefeatRequest { NetId = ladybug };

        var refused = await fixture.CallAsync(other, EngineActions.Defeat, request);
        var defeated = await fixture.CallAsync(owner, EngineActions.Defeat, request);

        Assert.Equal(EngineActions.DefeatErrors.NotOwner.Code, refused.Error?.Code);
        Assert.True(defeated.Ok);
        Assert.False(fixture.Room.Entities.TryGetByStableId("ladybug-1", out _));
        Assert.Equal([ladybug], other.Events(EngineActions.Defeated).Select(defeat => defeat.NetId));
    }

    [Fact]
    public async Task TheNestOnMeadow2SendsTwoDelegatedLadybugs()
    {
        await using var fixture = await StartMeadow("level.meadow-2");
        var ada = fixture.Join("Ada");
        fixture.Advance(TimeSpan.FromSeconds(1));

        var spawned = ada.Owned
            .Select(netId => fixture.Room.Entities.TryGet(netId, out var entity) ? entity : default)
            .Where(entity => entity.Prefab == "prefab.ladybug" && entity.StableId.StartsWith("ladybug-nest-", StringComparison.Ordinal))
            .ToList();

        Assert.Equal(2, spawned.Count);
    }
}
