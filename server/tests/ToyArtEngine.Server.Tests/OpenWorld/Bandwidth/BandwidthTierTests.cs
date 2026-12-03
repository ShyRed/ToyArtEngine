using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Bandwidth;

/// <summary>M13 contract §15, ADR 0091 (NET-19): relevance tiers and the per-member send budget.</summary>
public sealed class BandwidthTierTests
{
    [Theory]
    [InlineData(0, 1, true)]
    [InlineData(1, 3, true)]
    [InlineData(2, 2, true)]
    [InlineData(2, 3, false)]
    [InlineData(3, 4, true)]
    [InlineData(3, 2, false)]
    [InlineData(5, 6, false)]
    [InlineData(5, 8, true)]
    public void TiersAreDueEveryTickEverySecondAndEveryFourth(int distance, uint tick, bool due) =>
        Assert.Equal(due, InterestScope.IsDue(distance, tick, farInterval: 2, distantInterval: 4));

    [Fact]
    public async Task NearerEntitiesUpdateMoreOften()
    {
        await using var kit = new AuthorityKit(configure: options => options.Realtime.InterestRadius = 4);
        var (watcher, watcherClient, room, _) = kit.Join();
        kit.Place(room, watcher, watcherClient, 10, 10);
        var movers = new List<(Player Player, FakeRoomClient Client, double X)>();
        foreach (var x in new[] { 74.0, 138.0, 202.0 }) // Chunk distance 1, 2 and 3.
        {
            var (player, client, _, _) = kit.Join();
            kit.Place(room, player, client, x, 10);
            movers.Add((player, client, x));
        }

        kit.Tick(room, 3);
        watcherClient.Clear();
        for (var tick = 1; tick <= 16; tick++)
        {
            foreach (var (player, client, x) in movers)
            {
                AuthorityKit.Post(player, client, kit.State(player.NetId, x, 10 + (tick * 0.1)));
            }

            kit.Tick(room);
        }

        var updates = watcherClient.Snapshots.SelectMany(snapshot => snapshot.Updates).GroupBy(update => update.NetId).ToDictionary(group => group.Key, group => group.Count());
        Assert.Equal(16, updates[movers[0].Player.NetId]);
        Assert.Equal(8, updates[movers[1].Player.NetId]);
        Assert.Equal(4, updates[movers[2].Player.NetId]);
    }

    [Fact]
    public async Task TheBudgetDefersFarUpdatesAndBoundsTheBytes()
    {
        await using var kit = new AuthorityKit(configure: options => options.Realtime.Bandwidth.BytesPerSecond = 1024);
        var (watcher, watcherClient, room, _) = kit.Join();
        kit.Place(room, watcher, watcherClient, 10, 10);
        var movers = new List<(Player Player, FakeRoomClient Client, double X)>();
        for (var i = 0; i < 7; i++)
        {
            var (player, client, _, _) = kit.Join();
            var x = i < 6 ? 12.0 + i : 70.0; // Six in the watcher's Chunk, one in the next.
            kit.Place(room, player, client, x, 10);
            movers.Add((player, client, x));
        }

        kit.Tick(room, 40); // Spawns paid; the bucket refills.
        watcherClient.Clear();
        const int Ticks = 100; // 5 s at 20 Hz.
        for (var tick = 1; tick <= Ticks; tick++)
        {
            foreach (var (player, client, x) in movers)
            {
                AuthorityKit.Post(player, client, kit.State(player.NetId, x, 10 + (tick * 0.2)));
            }

            kit.Tick(room);
        }

        var bytes = watcherClient.Snapshots.Sum(snapshot => ProtocolCodec.Encode(snapshot).Length);
        Assert.InRange(bytes, 1, (1024 * Ticks / 20) + 1024);
        Assert.True(kit.Kit.Metrics.Sum("toyart.realtime.bandwidth.deferred") > 0, "nothing was deferred");
        var updates = watcherClient.Snapshots.SelectMany(snapshot => snapshot.Updates).GroupBy(update => update.NetId).ToDictionary(group => group.Key, group => group.Count());
        Assert.True(
            updates.GetValueOrDefault(movers[0].Player.NetId) > updates.GetValueOrDefault(movers[6].Player.NetId),
            "the nearer Entity is not preferred");
    }

    [Fact]
    public async Task WithoutTheBudgetEveryDueUpdateGoes()
    {
        await using var kit = new AuthorityKit(configure: options => options.Realtime.Bandwidth.Enabled = false);
        var (watcher, watcherClient, room, _) = kit.Join();
        kit.Place(room, watcher, watcherClient, 10, 10);
        var (player, client, _, _) = kit.Join();
        kit.Place(room, player, client, 20, 10);
        kit.Tick(room, 2);
        watcherClient.Clear();
        for (var tick = 1; tick <= 10; tick++)
        {
            AuthorityKit.Post(player, client, kit.State(player.NetId, 20, 10 + (tick * 0.2)));
            kit.Tick(room);
        }

        Assert.Equal(10, watcherClient.Snapshots.SelectMany(snapshot => snapshot.Updates).Count(update => update.NetId == player.NetId));
        Assert.Equal(0, kit.Kit.Metrics.Sum("toyart.realtime.bandwidth.deferred"));
    }
}
