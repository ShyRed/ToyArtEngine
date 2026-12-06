using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Persistence;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>NET-31, M20 contract §11.3, §11.4, ADR 0102: Local Players join Rooms as guest seats of one connection.</summary>
public sealed class LocalPlayerSeatTests
{
    [Fact]
    public async Task TwoPlayersOnOneConnectionFillATwoPlayerRoom()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 2);
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca);

        Assert.Equal(LocalSeatAnswer.Posted, kit.AddLocalPlayer(a, ca, slot: 1, requestId: 5));
        room.Tick(1050);
        var added = ca.Single<LocalPlayerAdded>();
        var (b, cb) = kit.Connect();
        var refused = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, RoomId = room.Id });

        Assert.Equal((5u, 1), (added.RequestId, added.Slot));
        Assert.NotEqual(joined.PlayerId, added.PlayerId);
        Assert.NotEqual(joined.PlayerNetId, added.PlayerNetId);
        Assert.Equal(2, room.Seats.Count);
        Assert.Equal(2, room.Members.Count);
        Assert.Equal(RoomRefusalReason.Full, refused!.Reason);
        var guest = a.GuestAt(1)!;
        Assert.Equal((1, a, a.AccountId + "#1", "Tester (P2)"), (guest.Seat, guest.Primary, guest.SeatKey, guest.DisplayName));
        Assert.Same(guest, room.Seats[guest.SeatKey]);
        Assert.Equal(added.PlayerId, room.Entities[added.PlayerNetId].OwnerPlayerId);
        Assert.Equal(2, kit.Manager.List(new ListRooms { RequestId = 3 }).Rooms.Single().Players);
    }

    [Fact]
    public async Task AFullRoomSeatsOneGuestAndRefusesTheNextWithFull()
    {
        await using var kit = new RoomTestKit(options => options.MaxPlayersPerRoom = 3);
        var (a, ca) = kit.Connect();
        var (other, co) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(other, co, new QuickJoin { RequestId = 1, Level = "level.test" });
        room.Tick(1050);

        Assert.Equal(LocalSeatAnswer.Posted, kit.AddLocalPlayer(a, ca, slot: 1, requestId: 7));
        var answer = kit.AddLocalPlayer(a, ca, slot: 2, requestId: 8);
        room.Tick(1100);

        Assert.Null(answer.Malformed);
        Assert.Equal((8u, 2, RoomRefusalReason.Full), (answer.Refusal!.RequestId, answer.Refusal.Slot, answer.Refusal.Reason));
        Assert.Single(ca.Messages.OfType<LocalPlayerAdded>());
        Assert.Null(a.GuestAt(2));
        Assert.Equal(3, room.Seats.Count);
        var log = Assert.Single(kit.Logs.Lines, line => line.Message.StartsWith("TAE8964", StringComparison.Ordinal));
        Assert.Equal(LogLevel.Information, log.Level);
    }

    [Fact]
    public async Task ABadSlotIsMalformedAndAPlayerInNoRoomIsRefused()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();

        var outside = kit.AddLocalPlayer(a, ca, slot: 1, requestId: 3);
        var (room, _) = kit.QuickJoin(a, ca);
        kit.AddLocalPlayer(a, ca, slot: 1);
        var badSlot = kit.AddLocalPlayer(a, ca, slot: 4);
        var primarySlot = kit.AddLocalPlayer(a, ca, slot: 0);
        room.Tick(1050);

        Assert.Equal((3u, RoomRefusalReason.NotInRoom), (outside.Refusal!.RequestId, outside.Refusal.Reason));
        Assert.Equal("TAE8965", badSlot.Malformed!.Code);
        Assert.Equal("TAE8965", primarySlot.Malformed!.Code);
        Assert.Single(ca.Messages.OfType<LocalPlayerAdded>());
    }

    [Fact]
    public async Task SinglePlayerModeSeatsFourPlayersFromTheOneConnection()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Mode = "SinglePlayer");
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);

        for (var slot = 1; slot <= 3; slot++)
        {
            Assert.Equal(LocalSeatAnswer.Posted, kit.AddLocalPlayer(a, ca, slot, (uint)slot));
        }

        room.Tick(1050);
        var (b, cb) = kit.Connect();
        var join = kit.Manager.Join(b, cb, new JoinRoom { RequestId = 1, RoomId = room.Id });

        Assert.Equal(4, room.Members.Count);
        Assert.Equal(3, ca.Messages.OfType<LocalPlayerAdded>().Count());
        Assert.Equal(RoomRefusalReason.SinglePlayer, join!.Reason);
    }

    [Fact]
    public async Task LeavingTheRoomRemovesEveryGuestSeatAndRemoveLocalPlayerRemovesOne()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        kit.AddLocalPlayer(a, ca, slot: 1, requestId: 1);
        kit.AddLocalPlayer(a, ca, slot: 2, requestId: 2);
        room.Tick(1050);
        var added = ca.Messages.OfType<LocalPlayerAdded>().ToList();

        kit.Manager.RemoveLocalPlayer(a, 2);
        room.Tick(1100);
        Assert.Null(a.GuestAt(2));
        Assert.Equal(3, room.Seats.Count);
        Assert.False(room.Entities.ContainsKey(added[1].PlayerNetId));
        Assert.True(room.Members.ContainsKey(added[0].PlayerId));

        kit.Manager.Leave(a, new LeaveRoom { RequestId = 9 });
        room.Tick(1150);

        Assert.Equal([b.PlayerId], room.Members.Keys);
        Assert.Equal([b.AccountId], room.Seats.Keys);
        Assert.Empty(a.Guests);
        Assert.False(room.Entities.ContainsKey(added[0].PlayerNetId));
        Assert.Single(ca.Messages.OfType<RoomLeft>()); // One RoomLeft for the connection, none per guest seat.
    }

    [Fact]
    public async Task GuestSeatsDropResumeAndExpireWithTheirPrimary()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.ResumeGrace = TimeSpan.FromSeconds(10));
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, nowMs: 0);
        kit.AddLocalPlayer(a, ca, slot: 1);
        room.Tick(50);
        var guest = a.GuestAt(1)!;

        Assert.True(a.TryDetach(ca, 100));
        RoomManager.OnDisconnected(a, ca);
        room.Tick(100);
        Assert.Null(room.Members[guest.PlayerId].Client);

        var again = new FakeRoomClient();
        Assert.True(a.TryAttach(again, out _));
        RoomManager.OnResumed(a, again);
        room.Tick(5_000);
        Assert.Same(again, ((GuestSeatClient)room.Members[guest.PlayerId].Client!).Connection);
        Assert.Same(guest, a.GuestAt(1));

        Assert.True(a.TryDetach(again, 6_000));
        RoomManager.OnDisconnected(a, again);
        room.Tick(6_000);
        room.Tick(16_000);

        Assert.Empty(room.Members);
        Assert.Empty(room.Seats);
        Assert.True(guest.IsExpired);
    }

    [Fact]
    public async Task ALevelChangeRemovesGuestSeats()
    {
        await using var kit = new AuthorityKit();
        kit.Levels.Levels["level.next"] = AuthorityKit.Level("level.next");
        var (a, ca, room, _) = kit.Join();
        kit.Kit.AddLocalPlayer(a, ca, slot: 1);
        kit.Tick(room);
        var guest = a.GuestAt(1)!;

        Assert.Null(room.TryStartLevelChange(a.PlayerId, "level.next", LevelChangeReason.Change, out var loaded));
        await kit.TickUntilAsync(room, () => loaded.IsCompleted);

        Assert.False(room.Members.ContainsKey(guest.PlayerId));
        Assert.Null(a.GuestAt(1));
        Assert.Equal([a.AccountId], room.Seats.Keys);
    }

    [Fact]
    public async Task AGuestSeatOwnsWhatItRequestsAndItsConnectionGetsNoEchoOfIt()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("crate", 2, 2)]));
        var (a, ca, room, joined) = kit.Join();
        var (b, cb, _, _) = kit.Join();
        kit.Kit.AddLocalPlayer(a, ca, slot: 1);
        kit.Tick(room);
        var guest = a.GuestAt(1)!;
        AuthorityKit.Post(guest, ca, kit.State(guest.NetId, 1, 1));
        kit.Place(room, a, ca, 0, 0);
        kit.Place(room, b, cb, 3, 3);
        var crate = AuthorityKit.NetIdOf(room, "crate");

        AuthorityKit.Ownership(guest, ca, 4, crate);
        kit.Tick(room, 2);

        Assert.Equal(guest.PlayerId, room.Entities[crate].OwnerPlayerId);
        var granted = ca.Messages.OfType<OwnershipChanged>().Single(change => change.RequestId == 4);
        Assert.True(granted.Granted);
        Assert.Equal(guest.PlayerId, granted.OwnerPlayerId);
        Assert.Contains(cb.Snapshots, snapshot => snapshot.Spawns.Any(spawn => spawn.NetId == guest.NetId));
        Assert.DoesNotContain(ca.Snapshots, snapshot => snapshot.Spawns.Any(spawn => spawn.NetId == guest.NetId) || snapshot.Updates.Any(update => update.NetId == guest.NetId));
        Assert.Equal(joined.PlayerNetId, a.NetId);
    }

    [Fact]
    public async Task AGuestSeatsSaveNowWritesNothing()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, player, client, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        kit.AddLocalPlayer(player, client, slot: 1);
        room.Tick(nowMs + 50);
        var guest = player.GuestAt(1)!;
        RoomTestKit.Post(guest, client, 1, kit.State(guest.NetId, 4, 0, 4));
        room.Tick(nowMs + 100);
        var batches = writer.Batches.Count;

        Assert.True(await room.SaveNowAsync(room.Members[guest.PlayerId]));
        var ticket = room.QueueSaveNow(guest.PlayerId);
        Assert.Equal(batches, writer.Batches.Count); // Nothing was handed to the writer.
        Assert.True(ticket!.Committed.IsCompletedSuccessfully);

        kit.Manager.RemoveLocalPlayer(player, 1); // A departure writes no save either.
        room.Tick(nowMs + 150);
        room.Tick(nowMs + 20_000); // A flush after the interval: the primary's save only.

        var saves = writer.Batches.SelectMany(batch => batch.Saves).ToList();
        Assert.NotEmpty(saves);
        Assert.All(saves, save => Assert.Equal(1, save.Position.X, 3)); // The primary at (1, 0, 2), never the guest at (4, 0, 4).
    }

    [Fact]
    public async Task OverTheWireGuestPlayerIdsAreAcceptedAndForeignOnesCloseTheConnection()
    {
        await using var app = await EngineApp.StartAsync();
        var (a, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        var (b, welcomeB) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await using var __ = b;
        await a.QuickJoinAsync();
        await b.QuickJoinAsync();

        await a.SendAsync(new AddLocalPlayer { RequestId = 1, Slot = 1, Components = [] });
        var added = await a.ExpectAsync<LocalPlayerAdded>();
        await a.SendAsync(new RequestOwnership { RequestId = 2, NetId = 999, PlayerId = added.PlayerId });
        var answer = await a.ExpectAsync<OwnershipChanged>(change => change.RequestId == 2);
        Assert.False(answer.Granted); // Answered for the guest seat (no such Entity), not rejected.

        await a.SendAsync(new RequestOwnership { RequestId = 3, NetId = 999, PlayerId = welcomeB.PlayerId });
        var disconnect = await a.ExpectAsync<Disconnect>();

        Assert.Equal((DisconnectReason.MalformedMessage, "TAE8905"), (disconnect.Reason, disconnect.Code));
        Assert.Contains(app.Logs.Lines, line => line.Message.Contains("RequestOwnership.playerId", StringComparison.Ordinal));
    }

    [Fact]
    public async Task OverTheWireASecondAddOfOneSlotIsAnsweredWithTheSameSeat()
    {
        await using var app = await EngineApp.StartAsync();
        var (a, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await a.QuickJoinAsync();

        await a.SendAsync(new AddLocalPlayer { RequestId = 1, Slot = 2, Components = [] });
        var first = await a.ExpectAsync<LocalPlayerAdded>();
        await a.SendAsync(new AddLocalPlayer { RequestId = 2, Slot = 2, Components = [] });
        var again = await a.ExpectAsync<LocalPlayerAdded>(added => added.RequestId == 2);

        Assert.Equal((2, first.PlayerId, first.PlayerNetId), (again.Slot, again.PlayerId, again.PlayerNetId));
        Assert.DoesNotContain(a.Received, message => message is Disconnect);
    }

    [Fact]
    public async Task AResumeKeepsTheGuestSeatsAndListsThemInTheWelcome()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        var a = await RealtimeTestClient.ConnectAsync(app.Server);
        var welcome = await a.HelloAsync(token);
        await a.QuickJoinAsync();
        await a.SendAsync(new AddLocalPlayer { RequestId = 1, Slot = 3, Components = [] });
        var added = await a.ExpectAsync<LocalPlayerAdded>();
        Assert.Empty(welcome.LocalPlayers);

        await a.DisposeAsync(); // Abrupt drop.
        await using var again = await RealtimeTestClient.ConnectAsync(app.Server);
        var resumed = await again.HelloAsync("", welcome.ResumeToken);

        Assert.True(resumed.Resumed);
        var seat = Assert.Single(resumed.LocalPlayers);
        Assert.Equal((3, added.PlayerId, added.PlayerNetId), (seat.Slot, seat.PlayerId, seat.PlayerNetId));
        await again.SendAsync(new RequestOwnership { RequestId = 5, NetId = 999, PlayerId = added.PlayerId });
        Assert.False((await again.ExpectAsync<OwnershipChanged>(change => change.RequestId == 5)).Granted);
    }
}
