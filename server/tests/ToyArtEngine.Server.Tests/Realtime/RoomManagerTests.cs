using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>NET-06, SRV-06, SRV-29, M09 contract §8.1: create, list, join, quick join, limits, replacement, empty timeout and single-player mode.</summary>
public sealed class RoomManagerTests
{
    [Fact]
    public async Task CreateMakesARoomThePlayerJoinsOnTheNextTick()
    {
        await using var kit = new RoomTestKit();
        var (player, client) = kit.Connect();

        Assert.Null(kit.Manager.Create(player, client, new CreateRoom { RequestId = 7, Level = "level.tabletop", IsPrivate = true }));
        var room = Assert.Single(kit.Manager.Rooms);
        Assert.Empty(client.Messages); // RoomJoined comes from the Room's Tick.
        room.Tick(1000);

        var joined = client.Single<RoomJoined>();
        Assert.Equal(7u, joined.RequestId);
        Assert.Equal(player.PlayerId, joined.PlayerId);
        Assert.Equal(1u, joined.PlayerNetId);
        Assert.Equal("level.tabletop", joined.Room.Level);
        Assert.True(joined.Room.IsPrivate);
        Assert.Equal(8, joined.Room.MaxPlayers);
        Assert.Equal(1, joined.Room.Players);
        Assert.Matches("^r[a-z2-7]{12}$", joined.Room.RoomId);
        Assert.Matches("^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$", joined.Room.JoinCode);
        Assert.Same(room, player.Room);
        Assert.Equal(1u, player.NetId);
    }

    [Fact]
    public async Task ASlowGameWorldLoadDoesNotHoldOtherConnectionsRoomRequests()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var worlds = new BlockingWorldStore(entered, release);
        await using var kit = new RoomTestKit(services: Persistence.PersistenceTestKit.Services(new Persistence.RecordingWriter(), worlds));
        var (slow, slowClient) = kit.Connect();
        var creating = Task.Run(() => kit.Manager.Create(slow, slowClient, new CreateRoom { RequestId = 1, Level = "level.big" }), TestContext.Current.CancellationToken);
        Assert.True(entered.Wait(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken));

        try
        {
            var (other, otherClient) = kit.Connect();
            var others = Task.Run(
                () =>
                {
                    kit.Manager.List(new ListRooms { RequestId = 2 });
                    return kit.Manager.Create(other, otherClient, new CreateRoom { RequestId = 3, Level = "level.small", IsPrivate = true });
                },
                TestContext.Current.CancellationToken);
            Assert.Null(await others.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken));
        }
        finally
        {
            release.Set();
        }

        Assert.Null(await creating);
    }

    [Fact]
    public async Task ListShowsOpenPublicRoomsMostPlayersFirst()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (c, cc) = kit.Connect();
        var (d, cd) = kit.Connect();
        kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "level.one" });
        kit.Manager.Create(b, cb, new CreateRoom { RequestId = 1, Level = "level.two" });
        kit.Manager.Join(c, cc, new JoinRoom { RequestId = 1, RoomId = b.Room!.Id });
        kit.Manager.Create(d, cd, new CreateRoom { RequestId = 1, Level = "level.one", IsPrivate = true });

        var all = kit.Manager.List(new ListRooms { RequestId = 3 });
        var levelOne = kit.Manager.List(new ListRooms { RequestId = 4, Level = "level.one" });

        Assert.Equal(3u, all.RequestId);
        Assert.Equal(["level.two", "level.one"], all.Rooms.Select(room => room.Level));
        Assert.Equal([2, 1], all.Rooms.Select(room => room.Players));
        Assert.Equal(a.Room!.Id, Assert.Single(levelOne.Rooms).RoomId);
    }

    [Fact]
    public async Task JoinFindsARoomByIdOrByJoinCodeInAnyCase()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (c, cc) = kit.Connect();
        kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = true });
        var room = a.Room!;

        Assert.Null(kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, JoinCode = room.JoinCode.ToLowerInvariant() }));
        Assert.Null(kit.Manager.Join(c, cc, new JoinRoom { RequestId = 3, RoomId = room.Id }));

        Assert.Same(room, b.Room);
        Assert.Same(room, c.Room);
        Assert.Equal(3, room.Seats.Count);
    }

    [Fact]
    public async Task JoinRefusesUnknownRoomsAndFullRooms()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 1);
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "level.test" });

        var notFound = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, JoinCode = "ZZZZ" });
        var full = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 3, JoinCode = a.Room!.JoinCode });
        var nothing = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 4 });

        Assert.Equal((2u, RoomRefusalReason.NotFound, "TAE8909"), (notFound!.RequestId, notFound.Reason, notFound.Code));
        Assert.Equal((3u, RoomRefusalReason.Full, "TAE8908"), (full!.RequestId, full.Reason, full.Code));
        Assert.Equal(RoomRefusalReason.NotFound, nothing!.Reason);
        Assert.Null(b.Room);
    }

    [Fact]
    public async Task InvalidLevelKeysAreRefused()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();

        var created = kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "Level Tabletop" });
        var quick = kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 2, Level = "" });

        Assert.Equal((RoomRefusalReason.InvalidLevel, "TAE8909"), (created!.Reason, created.Code));
        Assert.Equal(RoomRefusalReason.InvalidLevel, quick!.Reason);
        Assert.Empty(kit.Manager.Rooms);
    }

    [Fact]
    public async Task TheRoomLimitRefusesNewRooms()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.MaxRooms = 1);
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = true });

        var created = kit.Manager.Create(b, cb, new CreateRoom { RequestId = 2, Level = "level.test" });
        var quick = kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 3, Level = "level.test" });

        Assert.Equal((RoomRefusalReason.RoomLimit, "TAE8910"), (created!.Reason, created.Code));
        Assert.Equal(RoomRefusalReason.RoomLimit, quick!.Reason);
    }

    [Fact]
    public async Task QuickJoinPicksTheFullestOpenPublicRoomOfTheLevel()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 3);
        var players = Enumerable.Range(0, 6).Select(_ => kit.Connect()).ToList();
        kit.Manager.Create(players[0].Player, players[0].Client, new CreateRoom { RequestId = 1, Level = "level.test" });
        kit.Manager.Create(players[1].Player, players[1].Client, new CreateRoom { RequestId = 1, Level = "level.test" });
        kit.Manager.Join(players[2].Player, players[2].Client, new JoinRoom { RequestId = 1, RoomId = players[1].Player.Room!.Id });
        kit.Manager.Create(players[3].Player, players[3].Client, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = true });
        kit.Manager.Create(players[4].Player, players[4].Client, new CreateRoom { RequestId = 1, Level = "level.other" });
        var fullest = players[1].Player.Room!;

        kit.Manager.QuickJoin(players[5].Player, players[5].Client, new QuickJoin { RequestId = 1, Level = "level.test" });

        Assert.Same(fullest, players[5].Player.Room);
        Assert.Equal(3, fullest.Seats.Count);
    }

    [Fact]
    public async Task QuickJoinOpensAPublicRoomWhenNoneHasASeat()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 1);
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();

        kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 1, Level = "level.test" });
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });

        Assert.Equal(2, kit.Manager.Rooms.Count);
        Assert.NotSame(a.Room, b.Room);
        Assert.False(b.Room!.IsPrivate);
    }

    [Fact]
    public async Task ConcurrentQuickJoinsNeverExceedTheSeats()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 4);
        var players = Enumerable.Range(0, 50).Select(_ => kit.Connect()).ToList();

        await Task.WhenAll(players.Select(entry => Task.Run(
            () => kit.Manager.QuickJoin(entry.Player, entry.Client, new QuickJoin { RequestId = 1, Level = "level.test" }),
            TestContext.Current.CancellationToken)));

        var rooms = kit.Manager.Rooms;
        Assert.All(rooms, room => Assert.InRange(room.Seats.Count, 1, 4));
        Assert.Equal(13, rooms.Count);
        Assert.Equal(50, rooms.Sum(room => room.Seats.Count));
    }

    [Fact]
    public async Task TwoQuickJoinsOfAnEmptyServerLandInOneRoom()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();

        await Task.WhenAll(
            Task.Run(() => kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 1, Level = "level.test" }), TestContext.Current.CancellationToken),
            Task.Run(() => kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" }), TestContext.Current.CancellationToken));

        Assert.Same(a.Room, b.Room);
        Assert.Single(kit.Manager.Rooms);
    }

    [Fact]
    public async Task JoiningAnotherRoomLeavesTheOldOneWithoutARoomLeft()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (old, joined) = kit.QuickJoin(a, ca, "level.one");
        ca.Clear();

        kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 2, Level = "level.two" });
        var next = a.Room!;
        old.Tick(2000);
        next.Tick(2000);

        Assert.NotSame(old, next);
        Assert.Empty(old.Seats);
        Assert.True(old.IsClosed); // Nobody else ever joined it: it closes at once.
        Assert.Same(next, Assert.Single(kit.Manager.Rooms));
        Assert.DoesNotContain(ca.Messages, message => message is RoomLeft);
        Assert.Equal(2u, ca.Single<RoomJoined>().RequestId);
        Assert.Equal(1u, joined.PlayerNetId);
    }

    [Fact]
    public async Task LeaveDespawnsThePlayersEntitiesAndAnswersRoomLeft()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca);
        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 1, RoomId = room.Id });
        room.Tick(1020);

        Assert.Null(kit.Manager.Leave(a, new LeaveRoom { RequestId = 9 }));
        Assert.Null(a.Room);
        Assert.Equal([b.AccountId], room.Seats.Keys);
        room.Tick(1050);

        var left = ca.Single<RoomLeft>();
        Assert.Equal((9u, LeaveReason.Left), (left.RequestId, left.Reason));
        Assert.False(room.Entities.ContainsKey(joined.PlayerNetId));
        Assert.Equal(b.PlayerId, Assert.Single(room.Entities).Value.OwnerPlayerId);

        var again = kit.Manager.Leave(a, new LeaveRoom { RequestId = 10 });
        Assert.Equal((10u, LeaveReason.Left), (again!.RequestId, again.Reason));
    }

    [Fact]
    public async Task ASecondPlayerOfTheSameAccountReplacesTheFirst()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 1);
        var (first, firstClient) = kit.Connect("account-1");
        var (second, secondClient) = kit.Connect("account-1");
        var (room, _) = kit.QuickJoin(first, firstClient);

        Assert.Null(kit.Manager.Join(second, secondClient, new JoinRoom { RequestId = 2, RoomId = room.Id }));
        room.Tick(1050);

        var left = firstClient.Single<RoomLeft>();
        Assert.Equal((0u, LeaveReason.Replaced, "TAE8916"), (left.RequestId, left.Reason, left.Code));
        Assert.Equal(DisconnectReason.Replaced, firstClient.DisconnectedWith);
        Assert.Equal("TAE8916", firstClient.DisconnectCode);
        Assert.True(first.IsExpired);
        Assert.Null(first.Room);
        Assert.Equal(second.PlayerId, Assert.Single(room.Members).Key);
        Assert.Equal(second.PlayerId, Assert.Single(room.Entities).Value.OwnerPlayerId);
        Assert.Contains(kit.Logs.Lines, line => line.Message.StartsWith("TAE8916", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AnEmptyRoomClosesAfterTheTimeout()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.EmptyRoomTimeout = TimeSpan.FromSeconds(60));
        var (a, ca) = kit.Connect();
        var (other, otherClient) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, nowMs: 0);
        kit.Manager.Join(other, otherClient, new JoinRoom { RequestId = 1, RoomId = room.Id });
        kit.Manager.Leave(other, new LeaveRoom { RequestId = 2 });
        kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 });

        room.Tick(1000);
        room.Tick(60_999);
        Assert.False(room.IsClosed);
        room.Tick(61_000);

        Assert.True(room.IsClosed);
        Assert.Empty(kit.Manager.Rooms);
        Assert.Equal(0, kit.Metrics.Sum("toyart.rooms.open"));
        Assert.Equal(2, kit.Metrics.Count("toyart.rooms.open"));
        var (b, cb) = kit.Connect();
        Assert.Equal(RoomRefusalReason.NotFound, kit.Manager.Join(b, cb, new JoinRoom { RequestId = 1, RoomId = room.Id })!.Reason);
    }

    [Fact]
    public async Task AReservedSeatKeepsAnEmptyRoomOpen()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.EmptyRoomTimeout = TimeSpan.FromMilliseconds(100));
        var (a, ca) = kit.Connect();
        var (other, otherClient) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, nowMs: 0);
        kit.Manager.Join(other, otherClient, new JoinRoom { RequestId = 1, RoomId = room.Id });
        kit.Manager.Leave(other, new LeaveRoom { RequestId = 2 });
        kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 });
        room.Tick(10);
        var (b, cb) = kit.Connect();
        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 3, RoomId = room.Id });

        Assert.False(kit.Manager.TryClose(room));
        room.Tick(500);

        Assert.False(room.IsClosed);
        Assert.Equal(3u, cb.Single<RoomJoined>().RequestId);
    }

    [Fact]
    public async Task SinglePlayerModeGivesEveryConnectionAPrivateRoomOfFourSeats()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Mode = "SinglePlayer");
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();

        Assert.Null(kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 1, Level = "level.test" }));
        Assert.Null(kit.Manager.Create(b, cb, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = false }));
        var join = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, JoinCode = a.Room!.JoinCode });
        var list = kit.Manager.List(new ListRooms { RequestId = 3 });

        Assert.NotSame(a.Room, b.Room);
        Assert.All(kit.Manager.Rooms, room => Assert.Equal((true, 4), (room.IsPrivate, room.MaxPlayers))); // One connection's Players (M20 §11.3).
        Assert.Equal((RoomRefusalReason.SinglePlayer, "TAE8911"), (join!.Reason, join.Code));
        Assert.Empty(list.Rooms);
        Assert.Equal(3u, list.RequestId);
    }

    [Fact]
    public async Task OnePlayerCreatingRoomsOverAndOverKeepsAtMostOneOpen()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();

        for (var request = 1u; request <= 101; request++)
        {
            Assert.Null(kit.Manager.Create(a, ca, new CreateRoom { RequestId = request, Level = "level.test", IsPrivate = true }));
        }

        Assert.Same(a.Room, Assert.Single(kit.Manager.Rooms));
        Assert.Equal(1, kit.Metrics.Sum("toyart.rooms.open"));
    }

    [Fact]
    public async Task ASecondPlayerCanStillCreateAndQuickJoin()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.MaxRooms = 3);
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (c, cc) = kit.Connect();
        for (var request = 1u; request <= 101; request++)
        {
            kit.Manager.Create(a, ca, new CreateRoom { RequestId = request, Level = "level.test", IsPrivate = true });
        }

        Assert.Null(kit.Manager.Create(b, cb, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = true }));
        Assert.Null(kit.Manager.QuickJoin(c, cc, new QuickJoin { RequestId = 1, Level = "level.test" }));

        Assert.Equal(3, kit.Manager.Rooms.Count);
        Assert.NotSame(a.Room, b.Room);
        Assert.NotNull(c.Room);
    }

    [Fact]
    public async Task AnotherConnectedPlayerOfTheAccountCannotOpenASecondSoloRoom()
    {
        await using var kit = new RoomTestKit();
        var (first, firstClient) = kit.Connect("account-1");
        var (second, secondClient) = kit.Connect("account-1");
        kit.Manager.Create(first, firstClient, new CreateRoom { RequestId = 1, Level = "level.test", IsPrivate = true });

        var created = kit.Manager.Create(second, secondClient, new CreateRoom { RequestId = 2, Level = "level.test", IsPrivate = true });
        var quick = kit.Manager.QuickJoin(second, secondClient, new QuickJoin { RequestId = 3, Level = "level.other" });

        Assert.Equal((RoomRefusalReason.RoomLimit, "TAE8910"), (created!.Reason, created.Code));
        Assert.Equal(RoomRefusalReason.RoomLimit, quick!.Reason);
        Assert.Single(kit.Manager.Rooms);
    }

    [Fact]
    public async Task LeavingASoloRoomClosesItAtOnceAndAnswersDirectly()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);

        var left = kit.Manager.Leave(a, new LeaveRoom { RequestId = 4 });

        Assert.Equal((4u, LeaveReason.Left), (left!.RequestId, left.Reason));
        Assert.True(room.IsClosed);
        Assert.Empty(kit.Manager.Rooms);
        Assert.Equal(0, kit.Metrics.Sum("toyart.rooms.open"));
    }

    [Fact]
    public async Task ARoomIsKeptWhenItsCreatorLeavesAfterAnotherAccountJoined()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        kit.Manager.Create(a, ca, new CreateRoom { RequestId = 1, Level = "level.test" });
        var room = a.Room!;
        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, RoomId = room.Id });
        kit.Manager.Leave(b, new LeaveRoom { RequestId = 3 });

        Assert.Null(kit.Manager.Leave(a, new LeaveRoom { RequestId = 4 }));

        Assert.False(room.IsClosed);
        Assert.Same(room, Assert.Single(kit.Manager.Rooms));
    }

    /// <summary>A Game World store whose load of "level.big" blocks its caller (a large World read synchronously).</summary>
    private sealed class BlockingWorldStore(ManualResetEventSlim entered, ManualResetEventSlim release) : ToyArtEngine.Server.Persistence.IWorldStore
    {
        public Task<ToyArtEngine.Server.Persistence.GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken)
        {
            if (worldId == "level.big")
            {
                entered.Set();
                release.Wait(TimeSpan.FromSeconds(10), cancellationToken);
            }

            return Task.FromResult(ToyArtEngine.Server.Persistence.GameWorldData.Empty(worldId));
        }
    }
}
