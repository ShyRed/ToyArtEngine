using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>M09 contract §9.2, §9.7: a skipped Snapshot keeps the baseline; skipping for <c>SlowConsumerTimeout</c> disconnects (TAE8914).</summary>
public sealed class SnapshotBackpressureTests
{
    [Fact]
    public async Task ASkippedSnapshotKeepsTheBaselineSoTheNextOneCarriesEverything()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        room.Tick(1050);

        cb.AcceptSnapshots = false;
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 1, 0, 1));
        room.Tick(1100);
        RoomTestKit.Post(a, ca, 2, kit.State(joinedA.PlayerNetId, 2, 0, 1));
        room.Tick(1150);
        var before = cb.Snapshots.Count;
        cb.AcceptSnapshots = true;
        room.Tick(1200);

        Assert.Equal(before + 1, cb.Snapshots.Count);
        var spawn = Assert.Single(cb.LastSnapshot.Spawns);
        Assert.Equal(2000, spawn.Transform.X);
        Assert.Null(room.Members[b.PlayerId].SkippingSinceMs);
        Assert.Null(cb.DisconnectedWith);
    }

    [Fact]
    public async Task SkippingForTheSlowConsumerTimeoutDisconnects()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.SlowConsumerTimeout = TimeSpan.FromSeconds(5));
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, nowMs: 0);

        ca.AcceptSnapshots = false;
        room.Tick(1000);
        room.Tick(5999);
        Assert.Null(ca.DisconnectedWith);
        room.Tick(6000);

        Assert.Equal(DisconnectReason.SlowConsumer, ca.DisconnectedWith);
        Assert.Equal("TAE8914", ca.DisconnectCode);
        var member = room.Members[a.PlayerId];
        Assert.Null(member.Client);
        Assert.Equal(6000, member.DisconnectedAtMs);
        Assert.Contains(kit.Logs.Lines, line => line.Message.StartsWith("TAE8914", StringComparison.Ordinal));

        // The Player keeps its seat for the grace window, like any dropped connection.
        Assert.Same(room, a.Room);
    }
}
