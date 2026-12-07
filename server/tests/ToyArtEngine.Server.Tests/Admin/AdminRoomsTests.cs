using System.Net;
using System.Text.Json;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.Admin.AdminTestKit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>SRV-18, M17 contract §5.2, §7.2: the admin Room routes, kick and broadcast.</summary>
public sealed class AdminRoomsTests
{
    [Fact]
    public async Task RoomsAreListedWithTheirPlayersAndDetail()
    {
        await using var app = await StartAsync();
        var (player, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = player;
        var joined = await player.QuickJoinAsync();
        using var admin = WithKey(app);

        using var list = await GetAsync(admin, "/api/admin/rooms");
        var rooms = (await JsonAsync(list)).GetProperty("rooms");
        using var detailResponse = await GetAsync(admin, "/api/admin/rooms/" + joined.Room.RoomId);
        var detail = await JsonAsync(detailResponse);

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        var room = Assert.Single(rooms.EnumerateArray());
        Assert.Equal(joined.Room.RoomId, room.GetProperty("roomId").GetString());
        Assert.Equal("room", room.GetProperty("kind").GetString());
        Assert.Equal("level.test", room.GetProperty("level").GetString());
        Assert.Equal(joined.Room.JoinCode, room.GetProperty("joinCode").GetString());
        Assert.Equal(1, room.GetProperty("players").GetInt32());
        Assert.True(room.GetProperty("responding").GetBoolean());
        var listed = Assert.Single(detail.GetProperty("players").EnumerateArray());
        Assert.Equal(joined.PlayerId, listed.GetProperty("playerId").GetInt32());
        Assert.True(listed.GetProperty("guest").GetBoolean());
        Assert.Equal(0, listed.GetProperty("guestSeats").GetInt32());
        Assert.StartsWith("c", listed.GetProperty("connectionId").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnUnknownRoomIs404Tae8513()
    {
        await using var app = await StartAsync();
        using var admin = WithKey(app);

        using var detail = await GetAsync(admin, "/api/admin/rooms/rnothere");
        using var kick = await PostAsync(admin, "/api/admin/rooms/rnothere/players/1/kick");
        using var broadcast = await PostAsync(admin, "/api/admin/broadcast", new { text = "hello", roomId = "rnothere" });

        Assert.Equal(HttpStatusCode.NotFound, detail.StatusCode);
        Assert.Equal("TAE8513", await CodeAsync(detail));
        Assert.Equal("TAE8513", await CodeAsync(kick));
        Assert.Equal("TAE8513", await CodeAsync(broadcast));
    }

    [Fact]
    public async Task AKickDisconnectsThePlayerWithTae8514()
    {
        await using var app = await StartAsync();
        var (player, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = player;
        var joined = await player.QuickJoinAsync();
        using var admin = WithKey(app);

        using var unknownPlayer = await PostAsync(admin, $"/api/admin/rooms/{joined.Room.RoomId}/players/9999/kick");
        using var kick = await PostAsync(admin, $"/api/admin/rooms/{joined.Room.RoomId}/players/{joined.PlayerId}/kick", new { reason = "Be nice." });
        var disconnect = await player.ExpectAsync<Disconnect>();

        Assert.Equal(HttpStatusCode.NotFound, unknownPlayer.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, kick.StatusCode);
        Assert.Equal(DisconnectReason.Kicked, disconnect.Reason);
        Assert.Equal("TAE8514", disconnect.Code);
        Assert.Equal("Be nice.", disconnect.Message);
    }

    [Fact]
    public async Task AKickReasonOver200CharactersIs422()
    {
        await using var app = await StartAsync();
        using var admin = WithKey(app);

        using var kick = await PostAsync(admin, "/api/admin/rooms/rnothere/players/1/kick", new { reason = new string('x', 201) });
        var problem = await JsonAsync(kick);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, kick.StatusCode);
        Assert.Equal("TAE8512", problem.GetProperty("code").GetString());
        Assert.Equal("reason", problem.GetProperty("problems")[0].GetProperty("path").GetString());
    }

    [Fact]
    public async Task ABroadcastReachesEveryConnectionOrARoomsMembers()
    {
        await using var app = await StartAsync();
        var (member, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = member;
        var (lobby, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = lobby;
        var joined = await member.QuickJoinAsync();
        using var admin = WithKey(app);

        using var everyone = await PostAsync(admin, "/api/admin/broadcast", new { text = "Restart in 5 minutes." });
        var toMember = await member.ExpectAsync<ServerNotice>();
        var toLobby = await lobby.ExpectAsync<ServerNotice>();
        using var roomOnly = await PostAsync(admin, "/api/admin/broadcast", new { text = "Room notice.", roomId = joined.Room.RoomId });
        var toRoom = await member.ExpectAsync<ServerNotice>(notice => notice.Text == "Room notice.");
        using var empty = await PostAsync(admin, "/api/admin/broadcast", new { text = "" });

        Assert.Equal(2, (await JsonAsync(everyone)).GetProperty("delivered").GetInt32());
        Assert.Equal("Restart in 5 minutes.", toMember.Text);
        Assert.Equal("Restart in 5 minutes.", toLobby.Text);
        Assert.Equal(1, (await JsonAsync(roomOnly)).GetProperty("delivered").GetInt32());
        Assert.Equal("Room notice.", toRoom.Text);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, empty.StatusCode);
        Assert.Equal("text", (await JsonAsync(empty)).GetProperty("problems")[0].GetProperty("path").GetString());
    }

    [Fact]
    public async Task ARoomThatDoesNotAnswerIsListedFromItsHeader()
    {
        await using var kit = new RoomTestKit();
        var (player, client) = kit.Connect();
        Assert.Null(kit.Manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = "level.test" }));

        var snapshots = await kit.Manager.SnapshotAsync(TestContext.Current.CancellationToken); // Nobody ticks the Room.

        var snapshot = Assert.Single(snapshots);
        Assert.False(snapshot.Responding);
        Assert.Equal(1, snapshot.PlayerCount);
        Assert.Empty(snapshot.Members);
    }

    [Fact]
    public async Task ARoomAnswersOnItsOwnThread()
    {
        await using var kit = new RoomTestKit();
        var (player, client) = kit.Connect();
        var (room, joined) = kit.QuickJoin(player, client);

        var reading = kit.Manager.SnapshotAsync(room.Id, TestContext.Current.CancellationToken);
        room.Tick(2000);
        var snapshot = await reading;

        Assert.NotNull(snapshot);
        Assert.True(snapshot.Responding);
        var member = Assert.Single(snapshot.Members);
        Assert.Equal(joined.PlayerId, member.PlayerId);
    }

    [Fact]
    public async Task AKickTakesTheConnectionsGuestSeatsAlong()
    {
        await using var kit = new RoomTestKit();
        var (player, client) = kit.Connect();
        var (room, _) = kit.QuickJoin(player, client);
        kit.AddLocalPlayer(player, client, slot: 1);
        room.Tick(1100);
        Assert.Equal(2, room.Members.Count);

        var guestId = room.Members.Values.Single(member => member.IsGuestSeat).Player.PlayerId;
        var kicking = kit.Manager.KickAsync(room.Id, guestId, null, TestContext.Current.CancellationToken);
        room.Tick(1200);
        var kicked = await kicking;

        Assert.NotNull(kicked);
        Assert.Equal(player.PlayerId, kicked.PlayerId);
        Assert.Empty(room.Members);
        Assert.Equal(DisconnectReason.Kicked, client.DisconnectedWith);
        Assert.Equal("TAE8514", client.DisconnectCode);
        Assert.True(player.IsExpired);
        Assert.Null(player.Room);
    }

    [Fact]
    public void RoomsAreCountedByKind()
    {
        using var kit = new RoomTestKitScope();
        var (player, client) = kit.Kit.Connect();
        kit.Kit.QuickJoin(player, client);

        var counts = kit.Kit.Manager.CountByKind();

        Assert.Equal([new KeyValuePair<string, int>("room", 1)], counts);
    }

    /// <summary>Disposes a <see cref="RoomTestKit"/> from a synchronous test.</summary>
    private sealed class RoomTestKitScope : IDisposable
    {
        public RoomTestKit Kit { get; } = new();

        public void Dispose() => Kit.DisposeAsync().AsTask().GetAwaiter().GetResult();
    }
}
