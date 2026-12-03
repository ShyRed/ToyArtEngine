using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>M13 contract §11.4: <see cref="IOpenWorlds.List"/>, <see cref="IOpenWorlds.ChunksAsync"/> and the JSON of <c>GET /api/worlds/{worldId}/chunks</c>.</summary>
public sealed class OpenWorldsServiceTests
{
    [Fact]
    public async Task TheRunningWorldListsItsSlotsSortedByChunkKey()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(2, -1), OpenWorldKit.Want(-1, 3, ToyArtEngine.Protocol.ChunkDetail.Low));
        await kit.SettleAsync(room);
        kit.Authority.Tick(room);
        await using var services = Services(kit);
        var worlds = new OpenWorlds(services);

        var chunks = await worlds.ChunksAsync(OpenWorldKit.World, TestContext.Current.CancellationToken);

        Assert.Equal([new ChunkKey(-1, 3), new ChunkKey(2, -1)], chunks.Select(chunk => chunk.Chunk));
        Assert.Equal([OpenWorldChunkState.Idle, OpenWorldChunkState.Active], chunks.Select(chunk => chunk.State));
        Assert.All(chunks, chunk => Assert.Equal(1, chunk.GeneratorVersions[OpenWorldKit.TerrainStep]));
        Assert.Equal(OpenWorldKit.World, Assert.Single(worlds.List()).WorldId);
    }

    [Fact]
    public async Task AnUnknownOrPlainWorldIsTae8950()
    {
        await using var kit = new OpenWorldKit();
        kit.Authority.Levels.Levels["level.plain"] = Authority.AuthorityKit.Level("level.plain");
        await using var services = Services(kit);
        var worlds = new OpenWorlds(services);

        var unknown = await Assert.ThrowsAsync<ToyArtException>(() => worlds.ChunksAsync("level.nowhere", TestContext.Current.CancellationToken));
        var plain = await Assert.ThrowsAsync<ToyArtException>(() => worlds.ChunksAsync("level.plain", TestContext.Current.CancellationToken));
        var stopped = await worlds.ChunksAsync(OpenWorldKit.World, TestContext.Current.CancellationToken); // Known, not running, nothing stored.

        Assert.Equal(ToyArtErrorCodes.NotOpenWorld, unknown.Code);
        Assert.Equal(ToyArtErrorCodes.NotOpenWorld, plain.Code);
        Assert.Empty(stopped);
    }

    [Fact]
    public void TheEndpointWritesChunkStatusesAsJson()
    {
        var status = new OpenWorldChunkStatus(new ChunkKey(-2, 5), OpenWorldChunkState.Evicted, 3, 40, 32, 9, new Dictionary<string, int> { ["terrain"] = 1 });
        using var stream = new MemoryStream();
        using (var json = new Utf8JsonWriter(stream))
        {
            OpenWorldEndpoints.Write(json, [status]);
        }

        Assert.Equal(
            """[{"chunk":{"x":-2,"z":5},"state":"evicted","revision":3,"lastEditSeq":40,"compactedThrough":32,"editOps":9,"generatorVersions":{"terrain":1}}]""",
            Encoding.UTF8.GetString(stream.ToArray()));
    }

    private static ServiceProvider Services(OpenWorldKit kit) => new ServiceCollection()
        .AddSingleton(kit.Authority.Kit.Manager)
        .AddSingleton<ILevelCatalog>(kit.Authority.Levels)
        .BuildServiceProvider();
}
