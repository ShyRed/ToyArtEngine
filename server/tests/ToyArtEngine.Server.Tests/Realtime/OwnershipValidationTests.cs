using System.Diagnostics.Metrics;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>SEC-07, M09 contract §9.8 step 2: updates for Entities the sender does not own are dropped, logged (TAE8906) and counted.</summary>
public sealed class OwnershipValidationTests
{
    [Fact]
    public async Task AnUpdateForAnotherPlayersEntityLeavesItUnchanged()
    {
        await using var app = await EngineApp.StartAsync();
        using var metrics = new MetricRecorder(app.Service<IMeterFactory>());
        var (a, welcomeA) = await RealtimeTestClient.ConnectGuestAsync(app);
        var (b, welcomeB) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await using var __ = b;
        var joinedA = await a.QuickJoinAsync();
        var joinedB = await b.QuickJoinAsync();
        Assert.Equal(joinedA.Room.RoomId, joinedB.Room.RoomId);

        await a.SendAsync(Update(welcomeA.PlayerId, joinedA.PlayerNetId, 1000));
        var spawn = await b.ExpectAsync<Snapshot>(snapshot => snapshot.Spawns.Any(entry => entry.NetId == joinedA.PlayerNetId));
        Assert.Equal(1000, spawn.Spawns.Single(entry => entry.NetId == joinedA.PlayerNetId).Transform.X);

        // B claims A's Net Id: dropped. A's next real move is what B sees.
        await b.SendAsync(Update(welcomeB.PlayerId, joinedA.PlayerNetId, 9000));
        await b.SendAsync(Update(welcomeB.PlayerId, joinedB.PlayerNetId, 2000));
        await a.ExpectAsync<Snapshot>(snapshot => snapshot.Spawns.Any(entry => entry.NetId == joinedB.PlayerNetId));
        await a.SendAsync(Update(welcomeA.PlayerId, joinedA.PlayerNetId, 1500));
        var moved = await b.ExpectAsync<Snapshot>(snapshot => snapshot.Updates.Any(entry => entry.NetId == joinedA.PlayerNetId));

        Assert.Equal(1500, moved.Updates.Single(entry => entry.NetId == joinedA.PlayerNetId).Transform!.X);
        Assert.DoesNotContain(b.Received.OfType<Snapshot>(), snapshot => snapshot.Updates.Any(entry => entry.Transform?.X == 9000));
        Assert.DoesNotContain(a.Received, message => message is Correction);
        var log = Assert.Single(app.Logs.Lines, line => line.Message.StartsWith("TAE8906", StringComparison.Ordinal));
        Assert.Equal(LogLevel.Warning, log.Level);
        Assert.Contains($"Player {welcomeB.PlayerId} ", log.Message, StringComparison.Ordinal);
        Assert.Contains($"owned by {welcomeA.PlayerId}", log.Message, StringComparison.Ordinal);
        Assert.Equal(1, metrics.Sum("toyart.realtime.rejected", "reason=notOwner"));
    }

    [Fact]
    public async Task RepeatedViolationsAreLoggedOncePerTenSecondsButAlwaysCounted()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 0, 0, 0));
        room.Tick(1050);

        for (var tick = 0; tick < 5; tick++)
        {
            RoomTestKit.Post(b, cb, (uint)tick, kit.State(joinedA.PlayerNetId, 9, 0, 0));
            room.Tick(1100 + (tick * 50));
        }

        RoomTestKit.Post(b, cb, 9, kit.State(joinedA.PlayerNetId, 9, 0, 0));
        room.Tick(11_100);

        Assert.Equal(0, room.Entities[joinedA.PlayerNetId].Transform!.Value.X);
        Assert.Equal(2, kit.Logs.Lines.Count(line => line.Message.StartsWith("TAE8906", StringComparison.Ordinal)));
        Assert.Equal(6, kit.Metrics.Sum("toyart.realtime.rejected", "reason=notOwner"));
    }

    private static OwnedUpdate Update(int playerId, uint netId, int xMillimetres) => new()
    {
        ClientSeq = 1,
        PlayerId = playerId,
        Entities =
        [
            new OwnedEntityState
            {
                NetId = netId,
                Transform = new NetTransform { X = xMillimetres, Rotation = Quantization.QuantizeRotation(0, 0, 0, 1) },
                Velocity = new NetVector(),
                Level = "level.test",
            },
        ],
    };
}
