using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.RoomCritical.CriticalRoomKit;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §10.2 and §10.4 across a member's and a Level's life: a resumed member gets the
/// current Critical Data again, a member away during a regeneration gets the new revision when it is
/// back, and a Level change sends the new Level's data after <c>LevelStart</c> and ends a preview
/// with TAE8949.
/// </summary>
public sealed class RoomCriticalLifecycleTests
{
    private const string Arena = "level.arena";

    [Fact]
    public async Task AResumedMemberGetsTheCurrentCriticalDataAgain()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (player, client, room, _) = kit.Authority.Join();
        Assert.Single(client.Messages.OfType<CriticalData>()); // Enqueued, but the connection was already dying.

        RoomManager.OnDisconnected(player, client);
        kit.Authority.Tick(room);
        var resumed = new FakeRoomClient();
        RoomManager.OnResumed(player, resumed);
        kit.Authority.Tick(room, 2);

        var again = resumed.Single<CriticalData>();
        Assert.Equal((1u, AuthorityKit.Yard), (again.Revision, again.Level));
    }

    [Fact]
    public async Task AMemberAwayDuringARegenerationGetsTheNewRevisionWhenItIsBack()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Produce = request => [Placements(Object(0, "tree", (int)request.WorldSeed, 0, 0))];
        var (editor, editorClient, room, _) = kit.Authority.Join();
        var (away, awayClient, _, _) = kit.Authority.Join();
        RoomManager.OnDisconnected(away, awayClient);
        kit.Authority.Tick(room);

        Preview(editor, editorClient, Params(1, 5));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => room.CriticalRevision == 2);
        Assert.Equal([1u], awayClient.Messages.OfType<CriticalData>().Select(data => data.Revision));

        var back = new FakeRoomClient();
        RoomManager.OnResumed(away, back);
        kit.Authority.Tick(room);

        Assert.Equal([2u], back.Messages.OfType<CriticalData>().Select(data => data.Revision));
    }

    [Fact]
    public async Task ALevelChangeSendsTheNewLevelsCriticalDataAfterLevelStart()
    {
        await using var kit = new CriticalRoomKit();
        kit.Authority.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10)]) with { Recipe = Recipe, DocumentRevision = "a1" };
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (player, client, room, _) = kit.Authority.Join();

        Assert.Null(room.TryChangeLevel(player.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<LevelChange>().Any());
        kit.Authority.Tick(room, 2);
        Assert.DoesNotContain(client.Messages.OfType<CriticalData>(), data => data.Level == Arena); // Not before LevelStart.

        var change = client.Single<LevelChange>();
        RoomManager.PostToRoom(player, new LevelReadyCommand(player, client, change.ChangeId, Arena));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<LevelStart>().Any());

        var messages = client.Messages.ToList();
        var start = messages.FindIndex(message => message is LevelStart);
        var data = messages.FindIndex(message => message is CriticalData { Level: Arena });
        Assert.True(data > start, "CriticalData of the new Level follows its LevelStart.");
        Assert.Equal((1u, Arena), (((CriticalData)messages[data]).Revision, ((CriticalData)messages[data]).Level));
        Assert.Equal(2, kit.Provider.Requests.Count);
    }

    [Fact]
    public async Task ALevelChangeEndsAWaitingPreviewWithTae8949()
    {
        await using var kit = new CriticalRoomKit(configure: options => options.Generation.LiveDebounce = TimeSpan.FromSeconds(5));
        kit.Authority.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10)]) with { Recipe = Recipe, DocumentRevision = "a1" };
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (player, client, room, _) = kit.Authority.Join();
        Preview(player, client, Params(7, 99));
        kit.Authority.Tick(room);
        Assert.True(room.CriticalPreviewActive);

        Assert.Null(room.TryChangeLevel(player.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<CriticalParamsResult>().Any());

        var result = client.Single<CriticalParamsResult>();
        Assert.Equal((7u, false, "TAE8949"), (result.RequestId, result.Ok, result.Code));
        Assert.False(room.CriticalPreviewActive);
        Assert.Equal(0, room.CriticalRegenerations);
        Assert.DoesNotContain(kit.Provider.Requests, request => request.WorldSeed == 99);
    }

    [Fact]
    public async Task OutputsThatBreakTheWireLimitsAreUnavailableInsteadOfSilentlyDropped()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Step(new string('s', 33), "placements", new PlacementData { Objects = [] })];
        var (_, client, room, _) = kit.Authority.Join();

        var unavailable = client.Single<CriticalUnavailable>();
        Assert.Equal("TAE8945", unavailable.Code);
        Assert.Contains("stepId", unavailable.Message, StringComparison.Ordinal);
        Assert.Empty(client.Messages.OfType<CriticalData>());
        Assert.Equal(0u, room.CriticalRevision);
        Assert.Null(ProtocolValidation.Validate(unavailable));
    }

    [Fact]
    public async Task AGameCodeLongerThanTheWireAllowsBecomesTae8946AndStaysInTheMessage()
    {
        const string GameCode = "BOULDER_FIELD_BROKEN_42";
        await using var kit = new CriticalRoomKit();
        kit.Provider.Fail = new CriticalGenerationException(GameCode, "the boulder field overflowed");
        var (player, client, room, _) = kit.Authority.Join();

        var unavailable = client.Single<CriticalUnavailable>();
        Assert.Equal("TAE8946", unavailable.Code);
        Assert.Contains(GameCode, unavailable.Message, StringComparison.Ordinal);
        Assert.Null(ProtocolValidation.Validate(unavailable));

        Preview(player, client, Params(3, 4));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<CriticalParamsResult>().Any());

        var result = client.Single<CriticalParamsResult>();
        Assert.Equal((false, "TAE8946"), (result.Ok, result.Code));
        Assert.Null(ProtocolValidation.Validate(result));
    }

    [Fact]
    public async Task AGameCodeThatFitsIsKept()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Fail = new CriticalGenerationException("GAME0001", "no boulders");
        var (_, client, _, _) = kit.Authority.Join();

        Assert.Equal(("GAME0001", "no boulders"), (client.Single<CriticalUnavailable>().Code, client.Single<CriticalUnavailable>().Message));
    }

    [Fact]
    public async Task SpawnPointObjectsUseTheConfiguredCharacterHeight()
    {
        await using var kit = new CriticalRoomKit(Level(spawnPoints: [AuthorityKit.SpawnPoint(9, 9, "elsewhere")]), options => options.Generation.SpawnCharacterHeight = 1.8);
        kit.Provider.Outputs = [Placements(Object(0, "spawnPoint", 1500, 1000, 2500))];

        var spawn = kit.Authority.Join().Joined.Spawn!;

        Assert.Equal(1.95, Math.Round(Quantization.DequantizePosition(spawn, 64).Y, 3)); // 1.0 + 0.05 + 1.8 / 2.
    }
}
