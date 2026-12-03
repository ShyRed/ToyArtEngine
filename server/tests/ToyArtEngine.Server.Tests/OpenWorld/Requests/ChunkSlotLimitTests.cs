using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Requests;

/// <summary>
/// M13 contract §12.1, §19.1 (SEC-17): requests start new Chunk slots at most at
/// <c>OpenWorld:ChunkSlotsPerSecond</c> per member and never beyond <c>OpenWorld:MaxChunkSlots</c>;
/// wants beyond either wait in the queue.
/// </summary>
public sealed class ChunkSlotLimitTests
{
    private static readonly OpenWorldSettings SmallRings = new(new StreamingRings(1, 1, 1), null, null);

    [Fact]
    public async Task ATeleportingMemberStartsNewSlotsOnlyAtTheConfiguredRate()
    {
        await using var kit = new OpenWorldKit(SmallRings, options => options.OpenWorld.ChunkSlotsPerSecond = 2);
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource(); // Slots stay Loading; only their creation counts.
        OpenWorldKit.Request(player, client, [.. Window(0, 0)]); // The burst: the whole 5 x 5 window.
        kit.Authority.Tick(room);
        Assert.Equal(25, room.ChunkSlots.Count);

        foreach (var far in new[] { 100, 200 })
        {
            AuthorityKit.Post(player, client, kit.Authority.State(player.NetId, (far * ChunkKey.ChunkSizeM) + 10, 10, level: OpenWorldKit.World, teleport: true));
            kit.Authority.Tick(room);
            OpenWorldKit.Request(player, client, [.. Window(far, 0)]);
            kit.Authority.Tick(room);
        }

        // Each teleport loads the 3 x 3 Chunks around the Player Character (exempt) plus the requests the
        // bucket allows: 2 per second over the 0.2 s that passed, so at most one more.
        Assert.InRange(room.ChunkSlots.Count, 25 + (2 * 9), 25 + (2 * 9) + 1);
        Assert.All(client.Messages.OfType<ChunkRefused>(), entry => Assert.Equal(ChunkRefusalReason.OutOfRange, entry.Reason)); // Deferred wants stay queued; only the windows left behind are dropped.

        kit.Authority.Wait(1000);
        var before = room.ChunkSlots.Count;
        kit.Authority.Tick(room);
        Assert.InRange(room.ChunkSlots.Count - before, 1, 2);
        kit.Provider.Gate.SetResult();
    }

    [Fact]
    public async Task RequestsNeverFillTheRoomBeyondMaxChunkSlots()
    {
        await using var kit = new OpenWorldKit(
            new OpenWorldSettings(new StreamingRings(1, 1, 4), null, null),
            options =>
            {
                options.OpenWorld.MaxChunkSlots = 64;
                options.OpenWorld.MaxQueuedRequests = 1024;
            });
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource();
        var wants = new List<ChunkWant>();
        for (var x = -5; x <= 5; x++)
        {
            for (var z = -5; z <= 5; z++)
            {
                wants.Add(OpenWorldKit.Want(x, z, ChunkDetail.Low, ChunkPriority.Ahead));
            }
        }

        OpenWorldKit.Request(player, client, [.. wants]);
        kit.Authority.Tick(room, 3);

        Assert.Equal(64, room.ChunkSlots.Count);
        Assert.Equal(121, room.Members.Values.Single().ChunkQueue.Count);
        Assert.Empty(client.Messages.OfType<ChunkRefused>());
        kit.Provider.Gate.SetResult();
    }

    private static IEnumerable<ChunkWant> Window(int centreX, int centreZ)
    {
        for (var x = centreX - 2; x <= centreX + 2; x++)
        {
            for (var z = centreZ - 2; z <= centreZ + 2; z++)
            {
                yield return OpenWorldKit.Want(x, z, ChunkDetail.Low, ChunkPriority.Ahead);
            }
        }
    }
}
