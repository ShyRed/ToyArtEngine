using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Pins;

/// <summary>
/// M13 contract §14.3: an upgrade that reaches the Room while the Chunk's slot is Loading (its
/// generation read the old pins) is applied once the load's Critical Data arrived, so the slot never
/// keeps old data or pairs the new revision with it.
/// </summary>
public sealed class UpgradeDuringLoadTests
{
    private static readonly ChunkKey Chunk = new(2, 0);

    [Fact]
    public async Task AnUpgradeArrivingWhileTheSlotLoadsReplacesTheLoadedData()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Chunk.X, Chunk.Z));
        await kit.Authority.TickUntilAsync(room, () => kit.Provider.Requests.Any(request => request.Chunk == Chunk));
        Assert.Equal(OpenWorldChunkState.Loading, room.ChunkSlots[Chunk].State);

        var upgraded = new CriticalChunkResult(Chunk, CriticalRoomKitRecipe, [OpenWorldKit.Terrain(new ChunkKey(7, 7))], 0, TimeSpan.Zero);
        room.Post(new ChunkUpgradedCommand(Chunk, 2, upgraded));
        kit.Authority.Tick(room);
        kit.Provider.Gate.SetResult();
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any(edits => edits.ChunkX == Chunk.X));

        var slot = room.ChunkSlots[Chunk];
        Assert.Equal(2u, slot.Revision);
        Assert.Same(upgraded, slot.Critical);
        var data = Assert.Single(client.Messages.OfType<CriticalData>(), message => message.ChunkX == Chunk.X);
        Assert.Equal(2u, data.Revision);
    }

    [Fact]
    public async Task AnOlderUpgradeThanTheLoadedRevisionIsIgnored()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Chunk.X, Chunk.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any(edits => edits.ChunkX == Chunk.X));
        var loaded = room.ChunkSlots[Chunk].Critical;

        room.Post(new ChunkUpgradedCommand(Chunk, 0, new CriticalChunkResult(Chunk, CriticalRoomKitRecipe, [OpenWorldKit.Terrain(new ChunkKey(7, 7))], 0, TimeSpan.Zero)));
        kit.Authority.Tick(room);

        Assert.Same(loaded, room.ChunkSlots[Chunk].Critical);
    }

    private static string CriticalRoomKitRecipe => OpenWorldKit.Level(new OpenWorldSettings(StreamingRings.Default, null, null)).Recipe!.Name;
}
