using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// NET-31, M20 contract §11.3, ADR 0102: guest seats and the Level flow (<c>busy</c> only while the
/// connection's own Player has not started), repeated <c>AddLocalPlayer</c> requests, what a removed
/// guest seat gives back, Interest Management around a guest Character, and guest <c>playerId</c>s on
/// <c>GameAction</c>, <c>EntityMessage</c> and <c>OwnedUpdate</c>.
/// </summary>
public sealed class LocalPlayerSeatFlowTests
{
    private const string Arena = "level.arena";
    private const double Chunk = 64;

    private static AuthorityKit NewKit()
    {
        var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("crate", 2, 2)]));
        kit.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10), AuthorityKit.SpawnPoint(12, 12)]);
        return kit;
    }

    private static void Ready(Player player, FakeRoomClient client, uint changeId) =>
        RoomManager.PostToRoom(player, new LevelReadyCommand(player, client, changeId, Arena));

    private static async Task<LevelChange> ChangeAsync(AuthorityKit kit, Room room, Player requester, FakeRoomClient client)
    {
        Assert.Null(room.TryChangeLevel(requester.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => client.Messages.OfType<LevelChange>().Any());
        return client.Messages.OfType<LevelChange>().Single();
    }

    private static double Centre(int chunk) => (chunk * Chunk) + 32;

    [Fact]
    public async Task AGuestSeatIsGrantedOnceItsPrimaryStartedWhileAnotherMemberStillLoads()
    {
        await using var kit = NewKit();
        var (a, ca, room, _) = kit.Join();
        var (_, cb, _, _) = kit.Join();
        var change = await ChangeAsync(kit, room, a, ca);
        Ready(a, ca, change.ChangeId); // The other member never reports LevelReady.
        kit.Wait(30_000);
        await kit.TickUntilAsync(room, () => ca.Messages.OfType<LevelStart>().Any());
        Assert.Equal(LevelFlowPhase.Started, room.LevelFlow);
        Assert.Empty(cb.Messages.OfType<LevelStart>());

        kit.Kit.AddLocalPlayer(a, ca, slot: 1, requestId: 5);
        kit.Tick(room);

        Assert.Empty(ca.Messages.OfType<LocalPlayerRefused>());
        var added = ca.Single<LocalPlayerAdded>();
        Assert.Equal((5u, 1), (added.RequestId, added.Slot));
        Assert.NotNull(added.Spawn); // Placed at once on the new Level.
        Assert.False(room.Members[added.PlayerId].AwaitingLevelStart);
        Assert.Equal(Arena, room.Entities[added.PlayerNetId].Level);
        Assert.Equal(LevelFlowPhase.Started, room.LevelFlow); // The other member still loads.
    }

    [Fact]
    public async Task AGuestSeatIsRefusedBusyWhileTheLevelLoadsOrWaitsOrItsPrimaryHasNotStarted()
    {
        await using var kit = NewKit();
        var (a, ca, room, _) = kit.Join();
        var (b, cb, _, _) = kit.Join();

        Assert.Null(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));
        kit.Kit.AddLocalPlayer(a, ca, slot: 1, requestId: 1); // Loading (or Waiting, if the load already posted back).
        await kit.TickUntilAsync(room, () => ca.Messages.OfType<LevelChange>().Any());
        var change = ca.Messages.OfType<LevelChange>().Single();
        Assert.Equal(LevelFlowPhase.Waiting, room.LevelFlow);
        kit.Kit.AddLocalPlayer(a, ca, slot: 1, requestId: 2);
        kit.Tick(room);

        Ready(b, cb, change.ChangeId); // Only the other member is ready: at the timeout it starts, the primary does not.
        kit.Wait(30_000);
        await kit.TickUntilAsync(room, () => cb.Messages.OfType<LevelStart>().Any());
        Assert.Equal(LevelFlowPhase.Started, room.LevelFlow);
        kit.Kit.AddLocalPlayer(a, ca, slot: 1, requestId: 3);
        kit.Tick(room);

        var refused = ca.Messages.OfType<LocalPlayerRefused>().ToList();
        Assert.Equal([1u, 2u, 3u], refused.Select(refusal => refusal.RequestId));
        Assert.All(refused, refusal => Assert.Equal(RoomRefusalReason.Busy, refusal.Reason));
        Assert.Null(a.GuestAt(1));
        Assert.Equal(2, room.Seats.Count);

        Ready(a, ca, change.ChangeId);
        await kit.TickUntilAsync(room, () => ca.Messages.OfType<LevelStart>().Any());
        kit.Kit.AddLocalPlayer(a, ca, slot: 1, requestId: 4);
        kit.Tick(room);
        Assert.Equal(4u, ca.Single<LocalPlayerAdded>().RequestId);
    }

    [Fact]
    public async Task ARepeatedAddIsRefusedBusyWhileReservedAndAnsweredAgainOnceSeated()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);

        Assert.Equal(LocalSeatAnswer.Posted, kit.AddLocalPlayer(a, ca, slot: 1, requestId: 1));
        var reserved = kit.AddLocalPlayer(a, ca, slot: 1, requestId: 2);
        room.Tick(1050);
        var first = ca.Single<LocalPlayerAdded>();
        Assert.Equal(LocalSeatAnswer.Posted, kit.AddLocalPlayer(a, ca, slot: 1, requestId: 3));
        room.Tick(1100);

        Assert.Null(reserved.Malformed);
        Assert.Equal((2u, 1, RoomRefusalReason.Busy), (reserved.Refusal!.RequestId, reserved.Refusal.Slot, reserved.Refusal.Reason));
        var again = ca.Messages.OfType<LocalPlayerAdded>().Last();
        Assert.Equal((3u, 1, first.PlayerId, first.PlayerNetId), (again.RequestId, again.Slot, again.PlayerId, again.PlayerNetId));
        Assert.Equal(2, room.Members.Count);
        Assert.Equal(2, room.Seats.Count);
        Assert.Null(ca.DisconnectedWith);
    }

    [Fact]
    public async Task RemovingAGuestSeatReleasesTheLevelEntitiesItOwned()
    {
        await using var kit = NewKit();
        var (a, ca, room, _) = kit.Join();
        var (b, cb, _, _) = kit.Join();
        kit.Kit.AddLocalPlayer(a, ca, slot: 1);
        kit.Tick(room);
        var guest = a.GuestAt(1)!;
        var guestNetId = guest.NetId;
        AuthorityKit.Post(guest, ca, kit.State(guestNetId, 1, 1));
        kit.Place(room, a, ca, 0, 0);
        kit.Place(room, b, cb, 3, 3);
        var crate = AuthorityKit.NetIdOf(room, "crate");
        AuthorityKit.Ownership(guest, ca, 4, crate);
        kit.Tick(room, 2);
        Assert.Equal(guest.PlayerId, room.Entities[crate].OwnerPlayerId);

        kit.Kit.Manager.RemoveLocalPlayer(a, 1);
        kit.Tick(room);

        Assert.True(room.Entities.ContainsKey(crate)); // A Level Entity stays.
        Assert.NotEqual(guest.PlayerId, room.Entities[crate].OwnerPlayerId);
        Assert.NotEqual(guest.PlayerId, room.Entities[crate].HeldByPlayerId);
        Assert.False(room.Entities.ContainsKey(guestNetId)); // Its Player Character is despawned.
        Assert.False(room.Members.ContainsKey(guest.PlayerId));
    }

    [Fact]
    public async Task InterestCoversEntitiesNearAGuestCharacterFarFromThePrimary()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities:
            [AuthorityKit.Entity("near-primary", Centre(0), Centre(0)), AuthorityKit.Entity("near-guest", Centre(4), Centre(4))]));
        var (a, ca, room, _) = kit.Join();
        var (b, cb, _, _) = kit.Join();
        kit.Kit.AddLocalPlayer(a, ca, slot: 1);
        kit.Tick(room);
        var guest = a.GuestAt(1)!;
        kit.Place(room, a, ca, Centre(0), Centre(0));
        kit.Place(room, b, cb, Centre(0) + 1, Centre(0));
        AuthorityKit.Post(guest, ca, kit.State(guest.NetId, Centre(4), Centre(4)));
        kit.Tick(room, 2);

        var seenByA = ca.Snapshots.SelectMany(snapshot => snapshot.Spawns).Select(spawn => spawn.StableId).ToHashSet();
        var seenByB = cb.Snapshots.SelectMany(snapshot => snapshot.Spawns).Select(spawn => spawn.StableId).ToHashSet();
        Assert.Contains("near-guest", seenByA);
        Assert.Contains("near-primary", seenByA);
        Assert.DoesNotContain("near-guest", seenByB); // Four Chunks from b's Character: not relevant to b.
    }

    [Fact]
    public async Task OverTheWireGuestPlayerIdsOnActionsMessagesAndUpdatesAreAccepted()
    {
        await using var app = await EngineApp.StartAsync();
        var (a, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await a.QuickJoinAsync();
        await a.SendAsync(new AddLocalPlayer { RequestId = 1, Slot = 1, Components = [] });
        var added = await a.ExpectAsync<LocalPlayerAdded>();

        await a.SendAsync(new GameAction { RequestId = 2, ActionTag = 10001, Payload = [0x90], PlayerId = added.PlayerId });
        var result = await a.ExpectAsync<GameActionResult>(answer => answer.RequestId == 2);
        await a.SendAsync(new EntityMessage { NetId = 999, MessageTag = 10100, Payload = [0x90], PlayerId = added.PlayerId });
        await a.SendAsync(new OwnedUpdate { ClientSeq = 1, PlayerId = added.PlayerId });
        await a.SendAsync(new RequestOwnership { RequestId = 3, NetId = 999, PlayerId = added.PlayerId });
        var answer = await a.ExpectAsync<OwnershipChanged>(change => change.RequestId == 3);

        Assert.Equal(10001, result.ActionTag); // Answered on the connection for the guest seat.
        Assert.False(answer.Granted); // Still connected after the EntityMessage and the OwnedUpdate.
        Assert.DoesNotContain(a.Received, message => message is Disconnect);
    }

    [Theory]
    [InlineData("GameAction")]
    [InlineData("EntityMessage")]
    [InlineData("OwnedUpdate")]
    public async Task OverTheWireAnotherConnectionsPlayerIdClosesTheConnection(string kind)
    {
        await using var app = await EngineApp.StartAsync();
        var (a, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        var (b, welcomeB) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await using var __ = b;
        await a.QuickJoinAsync();
        await b.QuickJoinAsync();
        await a.SendAsync(new AddLocalPlayer { RequestId = 1, Slot = 1, Components = [] });
        await a.ExpectAsync<LocalPlayerAdded>();
        var foreign = welcomeB.PlayerId;

        IProtocolMessage message = kind switch
        {
            "GameAction" => new GameAction { RequestId = 2, ActionTag = 10001, Payload = [0x90], PlayerId = foreign },
            "EntityMessage" => new EntityMessage { NetId = 999, MessageTag = 10100, Payload = [0x90], PlayerId = foreign },
            _ => new OwnedUpdate { ClientSeq = 1, PlayerId = foreign },
        };
        await a.SendAsync(message);
        var disconnect = await a.ExpectAsync<Disconnect>();

        Assert.Equal((DisconnectReason.MalformedMessage, "TAE8905"), (disconnect.Reason, disconnect.Code));
        Assert.Contains(app.Logs.Lines, line => line.Message.Contains(kind + ".playerId", StringComparison.Ordinal));
    }
}
