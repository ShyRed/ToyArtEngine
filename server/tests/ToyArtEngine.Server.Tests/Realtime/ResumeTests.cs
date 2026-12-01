using Microsoft.Extensions.Options;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>NET-15, ADR 0069, M09 contract §8.2, §9.3: a dropped Player resumes within the grace window with its id and Entity; after it, the Entity despawns.</summary>
public sealed class ResumeTests
{
    [Fact]
    public async Task AResumeKeepsThePlayerIdTheRoomAndTheEntityAndSendsAFullSnapshot()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        var a = await RealtimeTestClient.ConnectAsync(app.Server);
        var welcome = await a.HelloAsync(token);
        var joined = await a.QuickJoinAsync();
        var (b, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = b;
        await b.QuickJoinAsync();
        await a.SendAsync(Placement(welcome.PlayerId, joined.PlayerNetId));
        await b.ExpectAsync<Snapshot>(snapshot => snapshot.Spawns.Any(spawn => spawn.NetId == joined.PlayerNetId));

        await a.DisposeAsync(); // Abrupt drop, no close handshake.
        await using var again = await RealtimeTestClient.ConnectAsync(app.Server);
        var resumed = await again.HelloAsync("", welcome.ResumeToken);
        var full = await again.ExpectAsync<Snapshot>(snapshot => snapshot.Full);

        Assert.True(resumed.Resumed);
        Assert.Equal(welcome.PlayerId, resumed.PlayerId);
        Assert.Equal(joined.Room.RoomId, resumed.Room!.RoomId);
        Assert.Equal(joined.PlayerNetId, resumed.PlayerNetId);
        Assert.NotEqual(welcome.ResumeToken, resumed.ResumeToken);
        Assert.DoesNotContain(full.Spawns, spawn => spawn.NetId == joined.PlayerNetId); // Owners get no copy of their own Entity.
        await b.ExpectAsync<Snapshot>();
        Assert.DoesNotContain(b.Received.OfType<Snapshot>(), snapshot => snapshot.Despawns.Contains(joined.PlayerNetId));
    }

    [Fact]
    public async Task AfterTheGraceWindowTheEntityDespawnsAndTheTokenNoLongerResumes()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:ResumeGrace"] = "00:00:00.400" });
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        var a = await RealtimeTestClient.ConnectAsync(app.Server);
        var welcome = await a.HelloAsync(token);
        var joined = await a.QuickJoinAsync();
        var (b, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = b;
        await b.QuickJoinAsync();
        await a.SendAsync(Placement(welcome.PlayerId, joined.PlayerNetId));
        await b.ExpectAsync<Snapshot>(snapshot => snapshot.Spawns.Any(spawn => spawn.NetId == joined.PlayerNetId));

        await a.DisposeAsync();
        await b.ExpectAsync<Snapshot>(snapshot => snapshot.Despawns.Contains(joined.PlayerNetId));
        await using var again = await RealtimeTestClient.ConnectAsync(app.Server);
        var fresh = await again.HelloAsync(token, welcome.ResumeToken);

        Assert.False(fresh.Resumed);
        Assert.NotEqual(welcome.PlayerId, fresh.PlayerId);
        Assert.Null(fresh.Room);
        Assert.Equal(0u, fresh.PlayerNetId);
    }

    [Fact]
    public async Task TheGraceWindowRunsOnTheRoomsClock()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.ResumeGrace = TimeSpan.FromSeconds(60));
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, nowMs: 0);
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 0, 0, 0));
        room.Tick(50);

        Assert.True(a.TryDetach(ca, 100));
        RoomManager.OnDisconnected(a, ca);
        room.Tick(100);
        room.Tick(60_099);
        Assert.True(room.Entities.ContainsKey(joined.PlayerNetId));
        Assert.Null(room.Members[a.PlayerId].Client);

        room.Tick(60_100);

        Assert.Empty(room.Entities);
        Assert.Empty(room.Members);
        Assert.Empty(room.Seats);
        Assert.True(a.IsExpired);
        Assert.Null(a.Room);
    }

    [Fact]
    public async Task AResumeInsideTheWindowReattachesAndResetsTheBaseline()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, nowMs: 0);
        a.TryDetach(ca, 10);
        RoomManager.OnDisconnected(a, ca);
        room.Tick(50);

        var next = new FakeRoomClient();
        Assert.True(a.TryAttach(next, out var previous));
        Assert.Null(previous);
        RoomManager.OnResumed(a, next);
        room.Tick(100);

        Assert.Same(next, room.Members[a.PlayerId].Client);
        Assert.Null(room.Members[a.PlayerId].DisconnectedAtMs);
        Assert.True(Assert.Single(next.Snapshots).Full);
    }

    [Fact]
    public void ResumeTokensAreSingleUseRotatedAndBoundToTheGraceWindow()
    {
        var clock = new FakeClock();
        var registry = new PlayerRegistry(Options.Create(new ToyArtOptions()), clock);
        var player = registry.Create("account", "Tester");
        var client = new FakeRoomClient();
        player.TryAttach(client, out _);

        var first = registry.IssueResumeToken(player);
        var second = registry.IssueResumeToken(player);
        Assert.Null(registry.TryResume(first)); // Rotated away.
        Assert.Same(player, registry.TryResume(second));
        Assert.Null(registry.TryResume(second)); // Used up.

        var third = registry.IssueResumeToken(player);
        player.TryDetach(client, clock.GetUtcNow().ToUnixTimeMilliseconds());
        clock.Advance(TimeSpan.FromSeconds(61));
        Assert.Null(registry.TryResume(third)); // Grace window over.

        var expired = registry.Create("account", "Tester");
        var fourth = registry.IssueResumeToken(expired);
        expired.Expire();
        Assert.Null(registry.TryResume(fourth));
        Assert.Equal(player.PlayerId + 1, expired.PlayerId);
    }

    private static OwnedUpdate Placement(int playerId, uint netId) => new()
    {
        ClientSeq = 1,
        PlayerId = playerId,
        Entities =
        [
            new OwnedEntityState
            {
                NetId = netId,
                Transform = new NetTransform { X = 500, Rotation = Quantization.QuantizeRotation(0, 0, 0, 1) },
                Velocity = new NetVector(),
                Level = "level.test",
            },
        ],
    };
}
