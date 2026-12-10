using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// The seams between the Open World Room's Chunk slots and its Edit Layers (M13 contract §11.5,
/// §13.2, §14.2, §14.3) in one real Room: a brush reaches only the Chunk's subscribers and survives
/// eviction, an upgrade pushes the new revision, and every generation carries the Chunk's pins.
/// </summary>
public sealed class OpenWorldEditWiringTests
{
    private static readonly ChunkKey Edited = new(1, 0);

    private static EditTerrainRequest Raise() => new()
    {
        Mode = TerrainBrushMode.Raise,
        ChunkX = Edited.X,
        ChunkZ = Edited.Z,
        XMm = 10_000,
        ZMm = 10_000,
        RadiusMm = 2000,
        StrengthMm = 500,
        Material = "",
    };

    [Fact]
    public async Task ABrushGoesToSubscribersOnlyAndSurvivesEviction()
    {
        // Development turns on the Room thread checks (TAE8923) the DevHost runs with.
        await using var kit = new OpenWorldKit(configure: WithoutBuildRange, services: (services, owner) => services
            .AddSingleton<IPersistenceWriter>(_ => new MemoryWriter(owner.Authority.Worlds))
            .AddSingleton<IHostEnvironment>(new DevelopmentEnvironment()));
        var subscriber = kit.Authority.Join(OpenWorldKit.World);
        var other = kit.Authority.Join(OpenWorldKit.World);
        var room = subscriber.Room;
        Assert.Same(room, room.OpenWorldChunks);
        OpenWorldKit.Request(subscriber.Player, subscriber.Client, OpenWorldKit.Want(Edited.X, Edited.Z));
        await kit.Authority.TickUntilAsync(room, () => subscriber.Client.Messages.OfType<ChunkEdits>().Any());
        subscriber.Client.Clear();
        other.Client.Clear();

        Call(subscriber.Player, subscriber.Client, EngineActions.EditTerrain, Raise(), 1);
        kit.Authority.Tick(room);

        var answer = ResultOf(subscriber.Client, 1)!;
        Assert.True(answer.Ok, $"{answer.Error?.Code} {answer.Error?.Key}");
        var result = EngineActions.EditTerrain.Result.Decode(answer.Payload);
        Assert.Equal((Edited.X, 1u), (Assert.Single(result.Ops).ChunkX, result.Ops[0].Seq));
        Assert.Equal(EditOpKind.Terrain, Assert.Single(subscriber.Client.Single<EditOps>().Ops).Kind);
        Assert.Empty(other.Client.Messages.OfType<EditOps>());
        Assert.Equal(1, kit.Authority.Kit.Metrics.Sum("toyart.openworld.edits"));
        var before = room.DumpChunk(Edited);

        OpenWorldKit.Release(subscriber.Player, Edited);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);
        Assert.True(kit.TickUntilEvicted(room, Edited));
        subscriber.Client.Clear();
        OpenWorldKit.Request(subscriber.Player, subscriber.Client, OpenWorldKit.Want(Edited.X, Edited.Z));
        await kit.Authority.TickUntilAsync(room, () => subscriber.Client.Messages.OfType<ChunkEdits>().Any());

        Assert.Equal(before, room.DumpChunk(Edited));
        var edits = subscriber.Client.Single<ChunkEdits>();
        Assert.Equal(1u, edits.LastSeq);
        Assert.NotNull(Assert.Single(edits.Ops).Terrain);
    }

    /// <summary>
    /// M24 §6.4: the <c>world_edits</c> "op reaches B within 2 server Ticks" check on the Open World
    /// path the e2e timed (<c>EditKitPiece</c>, <c>IOpenWorldChunks.Broadcast</c> to the Chunk's
    /// subscribers), judged in Ticks.
    /// </summary>
    [Fact]
    public async Task AKitPieceReachesAnotherSubscriberOfTheChunkWithinTwoServerTicks()
    {
        await using var kit = new OpenWorldKit(configure: WithoutBuildRange);
        var builder = kit.Authority.Join(OpenWorldKit.World);
        var watcher = kit.Authority.Join(OpenWorldKit.World);
        var elsewhere = kit.Authority.Join(OpenWorldKit.World);
        var room = builder.Room;
        foreach (var member in new[] { builder, watcher })
        {
            OpenWorldKit.Request(member.Player, member.Client, OpenWorldKit.Want(Edited.X, Edited.Z));
            await kit.Authority.TickUntilAsync(room, () => member.Client.Messages.OfType<ChunkEdits>().Any());
        }

        watcher.Client.Clear();
        elsewhere.Client.Clear();
        var actionTick = room.ServerTick;
        Call(builder.Player, builder.Client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = Edited.X, ChunkZ = Edited.Z, Edit = Edits.KitPieceEditTests.Edit() }, 1);
        uint? arrived = null;
        for (var tick = 0; tick < 4 && arrived is null; tick++)
        {
            kit.Authority.Tick(room);
            if (watcher.Client.Messages.OfType<EditOps>().Any(message => !message.Full && message.Ops.Length > 0))
            {
                arrived = room.ServerTick;
            }
        }

        var answer = ResultOf(builder.Client, 1)!;
        Assert.True(answer.Ok, $"{answer.Error?.Code} {answer.Error?.Key}");
        Assert.NotNull(arrived);
        Assert.InRange(arrived.Value, actionTick, actionTick + 2);
        Assert.Equal(EditOpKind.KitPiece, Assert.Single(watcher.Client.Single<EditOps>().Ops).Kind);
        Assert.Empty(elsewhere.Client.Messages.OfType<EditOps>());
    }

    [Fact]
    public async Task AJoiningMemberGetsNoWholeWorldEditOps()
    {
        await using var kit = new OpenWorldKit();
        var (_, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Tick(room, 3);

        Assert.Empty(client.Messages.OfType<EditOps>()); // Each Chunk's layer comes with its ChunkEdits (§12.2).
    }

    [Fact]
    public async Task AnUpgradePushesTheNewRevisionToSubscribers()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Edited.X, Edited.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any());
        client.Clear();

        var upgraded = new CriticalChunkResult(Edited, Tests.RoomCritical.CriticalRoomKit.Recipe.Name, [OpenWorldKit.Terrain(new ChunkKey(5, 5))], 0, TimeSpan.Zero);
        room.Post(new ChunkUpgradedCommand(Edited, 2, upgraded));
        kit.Authority.Tick(room);

        var data = client.Single<CriticalData>();
        Assert.Equal((Edited.X, 2u), (data.ChunkX, data.Revision));
        Assert.Equal(2u, room.ChunkSlots[Edited].Revision);
        Assert.Equal(OpenWorldKit.HeightMm(new ChunkKey(5, 5), 0), room.EditedHeights(room.ChunkSlots[Edited])![0]);
    }

    [Fact]
    public async Task EveryGenerationCarriesTheChunksGeneratorPins()
    {
        var pins = new RecordingPins();
        await using var kit = new OpenWorldKit(services: (services, _) => services.AddSingleton<IGeneratorPins>(pins));
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Edited.X, Edited.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any());

        Assert.Contains(Edited, pins.Chunks);
        Assert.All(kit.Provider.Requests, request => Assert.Equal(1, request.VersionPins![OpenWorldKit.TerrainStep]));
    }

    /// <summary>A Development host environment.</summary>
    private sealed class DevelopmentEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;

        public string ApplicationName { get; set; } = "tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = new Microsoft.Extensions.FileProviders.NullFileProvider();
    }

    /// <summary>Pins every step of every Chunk to version 1 and records the Chunks asked for.</summary>
    private sealed class RecordingPins : IGeneratorPins
    {
        public System.Collections.Concurrent.ConcurrentBag<ChunkKey> Chunks { get; } = [];

        public Task<IReadOnlyDictionary<string, int>> ResolveAsync(string worldId, ChunkKey chunk, string recipe, CancellationToken cancellationToken)
        {
            Chunks.Add(chunk);
            return Task.FromResult<IReadOnlyDictionary<string, int>>(new Dictionary<string, int>(StringComparer.Ordinal) { [OpenWorldKit.TerrainStep] = 1 });
        }
    }
}
