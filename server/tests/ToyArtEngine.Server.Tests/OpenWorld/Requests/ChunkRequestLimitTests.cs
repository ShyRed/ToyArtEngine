using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Requests;

/// <summary>M13 contract §12.1, §19.1 (SEC-17): Chunk wants are checked in order and refused without starting a generation.</summary>
public sealed class ChunkRequestLimitTests
{
    [Fact]
    public async Task AWantBeyondTheLowDetailRadiusPlusOneIsOutOfRange()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World); // Chunk (0, 0).
        client.Clear();

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(7, 0, ChunkDetail.Low), OpenWorldKit.Want(8, 0, ChunkDetail.Low), OpenWorldKit.Want(-3, -8, ChunkDetail.Low));
        kit.Authority.Tick(room);

        var refused = client.Messages.OfType<ChunkRefused>().ToList();
        Assert.Equal([(8, 0), (-3, -8)], refused.Select(entry => (entry.ChunkX, entry.ChunkZ)));
        Assert.All(refused, entry => Assert.Equal((ChunkRefusalReason.OutOfRange, ToyArtErrorCodes.ChunkRequestOutOfRange), (entry.Reason, entry.Code)));
        Assert.DoesNotContain(kit.Provider.Requests, request => request.Chunk == new ChunkKey(8, 0) || request.Chunk == new ChunkKey(-3, -8));
        Assert.True(room.ChunkSlots.ContainsKey(new ChunkKey(7, 0)));
    }

    [Fact]
    public async Task TheRangeFollowsThePlayerCharacterAndUnplacedMembersUseTheHomeChunk()
    {
        await using var kit = new OpenWorldKit(level: info => info with { Chunk = new ChunkKey(20, 0) });
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(27, 0, ChunkDetail.Low), OpenWorldKit.Want(0, 0, ChunkDetail.Low));
        kit.Authority.Tick(room);

        Assert.Equal((0, ChunkRefusalReason.OutOfRange), client.Messages.OfType<ChunkRefused>().Select(entry => (entry.ChunkX, entry.Reason)).Single());
    }

    [Fact]
    public async Task AWantOutsideTheBoundsIsOutOfBounds()
    {
        await using var kit = new OpenWorldKit(new OpenWorldSettings(StreamingRings.Default, new ChunkBounds(-2, -2, 2, 2), null));
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(3, 0), OpenWorldKit.Want(2, 2));
        kit.Authority.Tick(room);

        var refused = client.Single<ChunkRefused>();
        Assert.Equal((3, ChunkRefusalReason.OutOfBounds, ToyArtErrorCodes.ChunkOutOfBounds), (refused.ChunkX, refused.Reason, refused.Code));
        Assert.DoesNotContain(kit.Provider.Requests, request => request.Chunk == new ChunkKey(3, 0));
    }

    [Fact]
    public async Task TheThirtyThirdQueuedWantIsQueueFull()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource(); // Every slot stays Loading: nothing is served.
        var wants = new List<ChunkWant>();
        for (var x = -3; x <= 3; x++)
        {
            for (var z = -2; z <= 2; z++)
            {
                wants.Add(OpenWorldKit.Want(x, z, ChunkDetail.Low, ChunkPriority.Ahead));
            }
        }

        OpenWorldKit.Request(player, client, [.. wants.Take(32)]);
        OpenWorldKit.Request(player, client, wants[0], wants[32]); // A repeat merges; a new one is the 33rd.
        kit.Authority.Tick(room);

        var refused = client.Single<ChunkRefused>();
        Assert.Equal((wants[32].ChunkX, wants[32].ChunkZ), (refused.ChunkX, refused.ChunkZ));
        Assert.Equal((ChunkRefusalReason.QueueFull, ToyArtErrorCodes.ChunkRequestQueueFull), (refused.Reason, refused.Code));
        Assert.Equal(32, room.Members.Values.Single().ChunkQueue.Count);
        kit.Provider.Gate.SetResult();
    }

    [Fact]
    public async Task ChecksRunInOrderBoundsThenRangeThenQueue()
    {
        await using var kit = new OpenWorldKit(new OpenWorldSettings(StreamingRings.Default, new ChunkBounds(-20, -20, 20, 20), null));
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource();
        var fill = new List<ChunkWant>();
        for (var x = -3; x <= 3 && fill.Count < 32; x++)
        {
            for (var z = -3; z <= 3 && fill.Count < 32; z++)
            {
                fill.Add(OpenWorldKit.Want(x, z, ChunkDetail.Low, ChunkPriority.Ahead));
            }
        }

        OpenWorldKit.Request(player, client, [.. fill]); // The queue is full now.
        OpenWorldKit.Request(
            player,
            client,
            OpenWorldKit.Want(30, 0, ChunkDetail.Low), // Outside the bounds and out of range: OutOfBounds.
            OpenWorldKit.Want(9, 0, ChunkDetail.Low), // Out of range with a full queue: OutOfRange.
            OpenWorldKit.Want(4, 4, ChunkDetail.Low)); // In range with a full queue: QueueFull.
        kit.Authority.Tick(room);

        Assert.Equal(
            [(30, ChunkRefusalReason.OutOfBounds), (9, ChunkRefusalReason.OutOfRange), (4, ChunkRefusalReason.QueueFull)],
            client.Messages.OfType<ChunkRefused>().Select(entry => (entry.ChunkX, entry.Reason)));
        Assert.DoesNotContain(kit.Provider.Requests, request => request.Chunk.X is 30 or 9 || request.Chunk == new ChunkKey(4, 4));
        kit.Provider.Gate.SetResult();
    }

    [Fact]
    public async Task RepeatedWantsMergeHigherDetailAndPriorityWin()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource();

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(2, 2, ChunkDetail.Low, ChunkPriority.Ahead), OpenWorldKit.Want(2, 2, ChunkDetail.Full, ChunkPriority.Ahead, 3, 9));
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(2, 2, ChunkDetail.Low, ChunkPriority.Now, 3, 9));
        kit.Authority.Tick(room);

        var want = Assert.Single(room.Members.Values.Single().ChunkQueue.Values);
        Assert.Equal((ChunkDetail.Full, ChunkPriority.Now, 3u, 9u), (want.Detail, want.Priority, want.KnownRevision, want.KnownEditSeq));
        Assert.Empty(client.Messages.OfType<ChunkRefused>());
        kit.Provider.Gate.SetResult();
    }

    [Fact]
    public async Task AMergedLowAndFullWantGetsBothReplies()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(2, 1, ChunkDetail.Low, ChunkPriority.Ahead), OpenWorldKit.Want(2, 1, ChunkDetail.Full, ChunkPriority.Ahead));
        await kit.SettleAsync(room);
        kit.Authority.Tick(room);

        Assert.Contains(client.Messages.OfType<ChunkSummary>(), summary => (summary.ChunkX, summary.ChunkZ) == (2, 1));
        Assert.Contains(client.Messages.OfType<CriticalData>(), data => (data.ChunkX, data.ChunkZ) == (2, 1));
        Assert.Empty(room.Members.Values.Single().ChunkQueue);
    }

    [Fact]
    public async Task AQueuedWantDroppedAfterAMoveIsRefusedOutOfRange()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource(); // The want stays queued.
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(-5, 0, ChunkDetail.Low, ChunkPriority.Ahead), OpenWorldKit.Want(-5, 0, ChunkDetail.Full, ChunkPriority.Ahead));
        kit.Authority.Tick(room);
        client.Clear();

        AuthorityKit.Post(player, client, kit.Authority.State(player.NetId, (5 * ChunkKey.ChunkSizeM) + 10, 10, level: OpenWorldKit.World, teleport: true));
        kit.Authority.Tick(room);

        var refused = client.Messages.OfType<ChunkRefused>().Where(entry => (entry.ChunkX, entry.ChunkZ) == (-5, 0)).ToList();
        Assert.Equal([ChunkDetail.Full, ChunkDetail.Low], refused.Select(entry => entry.Detail));
        Assert.All(refused, entry => Assert.Equal((ChunkRefusalReason.OutOfRange, ToyArtErrorCodes.ChunkRequestOutOfRange), (entry.Reason, entry.Code)));
        Assert.Empty(room.Members.Values.Single().ChunkQueue);
        kit.Provider.Gate.SetResult();
    }

    [Fact]
    public async Task AtMostFourRepliesGoOutPerTick()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource();
        OpenWorldKit.Request(player, client, [.. Enumerable.Range(1, 10).Select(x => OpenWorldKit.Want(x % 5, x / 5, ChunkDetail.Low, ChunkPriority.Ahead))]);
        kit.Authority.Tick(room);
        kit.Provider.Gate.SetResult();
        await Task.Delay(100, TestContext.Current.CancellationToken); // The ten loads post back.
        var counts = new List<int>();
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (room.Members.Values.Single().ChunkQueue.Count > 0 && DateTime.UtcNow < deadline)
        {
            client.Clear();
            kit.Authority.Tick(room);
            counts.Add(client.Messages.OfType<ChunkSummary>().Count());
            await Task.Delay(5, TestContext.Current.CancellationToken);
        }

        Assert.Empty(room.Members.Values.Single().ChunkQueue);
        Assert.Equal(10, counts.Sum());
        Assert.All(counts, count => Assert.InRange(count, 0, 4));
        Assert.Contains(4, counts);
    }

    [Fact]
    public async Task AReleaseDropsQueuedWantsAndSubscriptions()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(1, 0));
        await kit.SettleAsync(room);
        kit.Authority.Tick(room);
        var member = room.Members.Values.Single();
        Assert.Contains(new ChunkKey(1, 0), member.Subscriptions);

        OpenWorldKit.Release(player, new ChunkKey(1, 0));
        kit.Authority.Tick(room);

        Assert.Empty(member.Subscriptions);
        Assert.Equal(OpenWorldChunkState.Idle, room.ChunkSlots[new ChunkKey(1, 0)].State);
    }
}
