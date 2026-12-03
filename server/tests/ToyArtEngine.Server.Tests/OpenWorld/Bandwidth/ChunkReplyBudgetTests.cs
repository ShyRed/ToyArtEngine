using ToyArtEngine.Protocol;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Bandwidth;

/// <summary>
/// M13 contract §15, ADR 0091: Chunk replies have their own per-member budget
/// (<c>OpenWorld:ChunkBytesPerSecond</c>) and never take Snapshot tokens or defer Snapshot updates.
/// </summary>
public sealed class ChunkReplyBudgetTests
{
    [Fact]
    public async Task ChunkRepliesNeitherTakeSnapshotTokensNorDeferUpdates()
    {
        await using var kit = new OpenWorldKit(configure: options => options.Realtime.Bandwidth.BytesPerSecond = 4096);
        var (watcher, watcherClient, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, watcher, watcherClient, 10, 10, OpenWorldKit.World);
        var (mover, moverClient, _, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, mover, moverClient, 20, 10, OpenWorldKit.World);
        var window = new List<ChunkKey>();
        for (var x = -1; x <= 1; x++)
        {
            for (var z = -1; z <= 1; z++)
            {
                window.Add(new ChunkKey(x, z));
            }
        }

        OpenWorldKit.Request(watcher, watcherClient, [.. window.Select(chunk => OpenWorldKit.Want(chunk.X, chunk.Z, ChunkDetail.Low, ChunkPriority.Ahead))]);
        await kit.Authority.TickUntilAsync(room, () => window.All(chunk => room.ChunkSlots.TryGetValue(chunk, out var slot) && slot.State != OpenWorldChunkState.Loading));
        kit.Authority.Tick(room, 40); // Spawns paid; the Snapshot bucket refills.
        watcherClient.Clear();
        var member = room.Members[watcher.PlayerId];
        const int Ticks = 40;
        var replies = 0;
        for (var tick = 1; tick <= Ticks; tick++)
        {
            // Four full Chunks every Tick, about 50 KB: far beyond the 4 KB/s Snapshot budget.
            OpenWorldKit.Release(watcher, [.. window]);
            OpenWorldKit.Request(watcher, watcherClient, [.. Enumerable.Range(tick * 4, 4).Select(i => window[i % window.Count]).Select(chunk => OpenWorldKit.Want(chunk.X, chunk.Z))]);
            AuthorityKit.Post(mover, moverClient, kit.Authority.State(mover.NetId, 20, 10 + (tick * 0.1), level: OpenWorldKit.World));
            kit.Authority.Tick(room);
            replies += watcherClient.Messages.Count(message => message is CriticalData);
            Assert.True(member.Budget.Tokens > 0, $"replies took Snapshot tokens at Tick {tick}");
            watcherClient.Clear();
        }

        Assert.True(replies >= Ticks, $"only {replies} Chunk replies were sent");
        Assert.True(member.ReplyBudget.Tokens < new ToyArtOptions().OpenWorld.ChunkBytesPerSecond, "the replies were not charged");
        Assert.Equal(0, kit.Authority.Kit.Metrics.Sum("toyart.realtime.bandwidth.deferred"));
    }
}
