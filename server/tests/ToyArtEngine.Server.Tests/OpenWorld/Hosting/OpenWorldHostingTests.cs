using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>M13 contract §11.1, §19.2: the shared Open World Room, its seat limit, its join answer and the refused Level change.</summary>
public sealed class OpenWorldHostingTests
{
    [Fact]
    public async Task CreateJoinAndQuickJoinLandInOneSharedRoom()
    {
        await using var kit = new OpenWorldKit();
        var first = kit.Authority.Join(OpenWorldKit.World);
        var (player, client) = kit.Authority.Kit.Connect();
        Assert.Null(kit.Authority.Kit.Manager.Create(player, client, new CreateRoom { RequestId = 2, Level = OpenWorldKit.World, IsPrivate = true }));
        kit.Authority.Tick(first.Room);

        Assert.Same(first.Room, player.Room);
        Assert.True(first.Room.HostsOpenWorld);
        Assert.False(first.Room.IsPrivate);
        Assert.Equal(64, first.Room.MaxPlayers);
        Assert.True(first.Joined.Room.OpenWorld);
        Assert.True(client.Single<RoomJoined>().Room.OpenWorld);
        Assert.Single(kit.Authority.Kit.Manager.Rooms);
    }

    [Fact]
    public async Task RoomJoinedCarriesTheLimitsTheServerEnforces()
    {
        await using var kit = new OpenWorldKit(new OpenWorldSettings(new StreamingRings(1, 2, 5), new ChunkBounds(-4, -3, 4, 3), 0));
        var joined = kit.Authority.Join(OpenWorldKit.World).Joined;

        var info = Assert.IsType<OpenWorldInfo>(joined.OpenWorld);
        Assert.Equal((1, 2, 5), (info.SimulateRadius, info.RenderRadius, info.LowDetailRadius));
        Assert.True(info.Bounded);
        Assert.Equal((-4, -3, 4, 3), (info.MinChunkX, info.MinChunkZ, info.MaxChunkX, info.MaxChunkZ));
        Assert.Equal((1, 32, 10, true), (info.RequestSlack, info.MaxQueuedRequests, info.EditsPerSecond, info.CanEdit));
    }

    [Fact]
    public async Task TheSixtyFifthPlayerIsRefusedAsFull()
    {
        await using var kit = new OpenWorldKit();
        var manager = kit.Authority.Kit.Manager;
        for (var i = 0; i < 64; i++)
        {
            var (player, client) = kit.Authority.Kit.Connect();
            Assert.Null(manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = OpenWorldKit.World }));
        }

        var (late, lateClient) = kit.Authority.Kit.Connect();
        var refused = manager.QuickJoin(late, lateClient, new QuickJoin { RequestId = 9, Level = OpenWorldKit.World });

        Assert.NotNull(refused);
        Assert.Equal(RoomRefusalReason.Full, refused.Reason);
        Assert.Equal(ToyArtErrorCodes.RoomFull, refused.Code);
        Assert.Single(manager.Rooms);
    }

    [Fact]
    public async Task ASmallerWorldLimitIsHonoured()
    {
        await using var kit = new OpenWorldKit(configure: options => options.MaxPlayersPerWorld = 2);
        var manager = kit.Authority.Kit.Manager;
        kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Join(OpenWorldKit.World);
        var (player, client) = kit.Authority.Kit.Connect();

        Assert.Equal(RoomRefusalReason.Full, manager.QuickJoin(player, client, new QuickJoin { RequestId = 3, Level = OpenWorldKit.World })?.Reason);
    }

    [Fact]
    public async Task LevelChangesAreRefusedWithTae8958()
    {
        await using var kit = new OpenWorldKit(configure: options => options.Realtime.LevelChange = "AnyPlayer");
        var (player, _, room, _) = kit.Authority.Join(OpenWorldKit.World);

        var error = room.TryChangeLevel(player.PlayerId, "level.other", LevelChangeReason.Change, null);
        var server = await Assert.ThrowsAsync<ToyArtException>(() => room.ChangeLevelAsync("level.other", LevelChangeReason.Change));

        Assert.Equal(ToyArtErrorCodes.OpenWorldLevelChange, error?.Code);
        Assert.Equal(ToyArtErrorCodes.OpenWorldLevelChange, server.Code);
        Assert.Equal(OpenWorldKit.World, room.Level);
    }

    [Fact]
    public async Task APlainRoomCannotChangeIntoAnOpenWorldLevel()
    {
        await using var kit = new AuthorityKit();
        kit.Levels.Levels["level.open"] = OpenWorldKit.Level(new OpenWorldSettings(StreamingRings.Default, null, null), "level.open");
        var (_, _, room, _) = kit.Join();

        var change = room.ChangeLevelAsync("level.open", LevelChangeReason.Change);
        await kit.TickUntilAsync(room, () => change.IsCompleted);

        var error = await Assert.ThrowsAsync<ToyArtException>(() => change);
        Assert.Equal(ToyArtErrorCodes.OpenWorldLevelChange, error.Code);
        Assert.Equal(AuthorityKit.Yard, room.Level);
        Assert.False(room.HostsOpenWorld);
        Assert.Equal(Rooms.LevelFlowPhase.Idle, room.LevelFlow);
    }

    [Fact]
    public async Task LivePreviewIsRefusedInAnOpenWorldRoom()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        var message = new CriticalParams
        {
            RequestId = 7,
            Level = OpenWorldKit.World,
            Recipe = new LevelRecipeSetting { Name = "recipe.any", Seed = 3, Overrides = [] },
        };

        Rooms.RoomManager.PostToRoom(player, new Rooms.CriticalParamsCommand(player, client, message));
        kit.Authority.Tick(room);

        var result = client.Single<CriticalParamsResult>();
        Assert.False(result.Ok);
        Assert.Equal(ToyArtErrorCodes.CriticalPreviewForbidden, result.Code);
    }

    [Fact]
    public async Task APlainLevelRoomStaysARoom()
    {
        await using var kit = new AuthorityKit();
        var (player, client, room, joined) = kit.Join();
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(0, 0));
        kit.Tick(room);

        Assert.False(room.HostsOpenWorld);
        Assert.False(joined.Room.OpenWorld);
        Assert.Null(joined.OpenWorld);
        Assert.Equal(8, room.MaxPlayers);
        var refused = client.Single<ChunkRefused>();
        Assert.Equal(ChunkRefusalReason.NotOpenWorld, refused.Reason);
        Assert.Equal(ToyArtErrorCodes.NotOpenWorld, refused.Code);
    }

    [Fact]
    public async Task AMalformedOpenWorldSettingIsNotHosted()
    {
        await using var kit = new OpenWorldKit(level: info => info with { OpenWorld = null, OpenWorldProblems = ["settings.openWorld.rings.render: must be at least simulate"] });
        var (player, client) = kit.Authority.Kit.Connect();

        var refused = kit.Authority.Kit.Manager.QuickJoin(player, client, new QuickJoin { RequestId = 4, Level = OpenWorldKit.World });

        Assert.Equal(RoomRefusalReason.InvalidLevel, refused?.Reason);
        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, refused?.Code);
        Assert.Empty(kit.Authority.Kit.Manager.Rooms);
    }

    [Fact]
    public async Task TheRoomIsListedWithItsSlots()
    {
        await using var kit = new OpenWorldKit();
        var (_, _, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, room.Members.Values.Single().Player, (Realtime.FakeRoomClient)room.Members.Values.Single().Client!, 10, 10, OpenWorldKit.World);
        await kit.SettleAsync(room);
        kit.Authority.Tick(room);

        var status = Assert.Single(kit.Authority.Kit.Manager.OpenWorldStatuses());
        Assert.Equal((OpenWorldKit.World, OpenWorldKit.World, room.Id, 1), (status.WorldId, status.Level, status.RoomId, status.Players));
        Assert.Equal(9, status.ActiveChunks); // The Player Character's Chunk and its ring of ActivationRadius 1.
        Assert.Equal(9, room.PublishedSlots.Count);
    }

    [Fact]
    public async Task ALargeRoomRebuildsItsSlotListAtMostEverySlotsOver64Ticks()
    {
        await using var kit = new OpenWorldKit(new OpenWorldSettings(new StreamingRings(1, 1, 20), null, null), options => options.OpenWorld.MaxQueuedRequests = 1024);
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource(); // Slots stay Loading.
        var wants = new List<ChunkWant>();
        for (var x = -16; x < 16; x++)
        {
            for (var z = -16; z < 16; z++)
            {
                wants.Add(OpenWorldKit.Want(x, z, ChunkDetail.Low, ChunkPriority.Ahead));
            }
        }

        OpenWorldKit.Request(player, client, [.. wants]);
        kit.Authority.Tick(room);
        for (var tick = 0; tick < 20 && room.PublishedSlots.Count != 1024; tick++)
        {
            kit.Authority.Tick(room); // Published at most 16 Ticks after the join's empty list.
        }

        var published = room.PublishedSlots;
        Assert.Equal(1024, published.Count);

        OpenWorldKit.Release(player, new ChunkKey(-16, -16));
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(17, 0, ChunkDetail.Low, ChunkPriority.Ahead));
        kit.Authority.Tick(room);
        Assert.Same(published, room.PublishedSlots); // 1025 slots: at most every 16 Ticks.

        kit.Authority.Tick(room, 15);
        Assert.Equal(1025, room.PublishedSlots.Count);
        kit.Provider.Gate.SetResult();
    }
}
