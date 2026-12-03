using System.Buffers.Binary;
using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.RoomCritical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// A persistence writer for Room tests: applies every batch to a <see cref="FakeWorlds"/> store at
/// once (Entity states upserted, removals deleted, Edit ops appended) and reports success, so a
/// Chunk that is evicted and loaded again reads what the Room wrote.
/// </summary>
internal sealed class MemoryWriter(FakeWorlds worlds) : IPersistenceWriter
{
    /// <summary>Every batch written, in order.</summary>
    public ConcurrentQueue<PersistenceBatch> Batches { get; } = new();

    /// <inheritdoc/>
    public bool TryEnqueue(PersistenceBatch batch)
    {
        ArgumentNullException.ThrowIfNull(batch);
        lock (worlds)
        {
            var world = worlds.Worlds.GetValueOrDefault(batch.WorldId) ?? GameWorldData.Empty(batch.WorldId);
            var entities = world.Entities.Where(entity => !batch.RemovedEntities.Contains(entity.StableId) && batch.Entities.All(next => next.StableId != entity.StableId)).ToList();
            entities.AddRange(batch.Entities);
            var ops = world.EditOps.Where(op => batch.EditOps.All(next => next.Chunk != op.Chunk || next.Seq != op.Seq)).Concat(batch.EditOps).ToList();
            worlds.Worlds[batch.WorldId] = new GameWorldData(batch.WorldId, ops, entities);
        }

        Batches.Enqueue(batch);
        batch.Committed?.Invoke(batch.Id, true);
        return true;
    }
}

/// <summary>
/// An <see cref="AuthorityKit"/> whose Level <see cref="World"/> is an Open World with a Level Recipe:
/// a <see cref="FakeCriticalProvider"/> answers every Chunk with a 65-sample terrain whose heights
/// derive from the Chunk Key, and an optional <see cref="MemoryWriter"/> persists what Rooms flush.
/// </summary>
internal sealed class OpenWorldKit : IAsyncDisposable
{
    /// <summary>The Open World Level the tests use.</summary>
    public const string World = AuthorityKit.Yard;

    /// <summary>The terrain step id.</summary>
    public const string TerrainStep = "terrain";

    private readonly ServiceProvider _services;

    /// <summary>Creates the kit.</summary>
    /// <param name="setting">The Level's Open World setting (default rings, unbounded when null).</param>
    /// <param name="configure">Changes the options.</param>
    /// <param name="level">Changes the Level info (spawn points, Entities).</param>
    /// <param name="services">Adds services (a recipe source, a writer) next to the provider.</param>
    public OpenWorldKit(OpenWorldSettings? setting = null, Action<ToyArtOptions>? configure = null, Func<LevelInfo, LevelInfo>? level = null, Action<IServiceCollection, OpenWorldKit>? services = null)
    {
        var collection = new ServiceCollection().AddSingleton<ICriticalDataProvider>(Provider);
        services?.Invoke(collection, this);
        _services = collection.BuildServiceProvider();
        var info = Level(setting ?? new OpenWorldSettings(StreamingRings.Default, null, null));
        Authority = new AuthorityKit(level?.Invoke(info) ?? info, configure, provider: _services);
        Provider.Produce = request => [Terrain(request.Chunk)];
    }

    /// <summary>The provider the Rooms use.</summary>
    public FakeCriticalProvider Provider { get; } = new();

    /// <summary>The Room kit.</summary>
    public AuthorityKit Authority { get; }

    /// <summary>The Open World Level info with a Level Recipe.</summary>
    /// <param name="setting">The setting.</param>
    /// <param name="key">The Level key.</param>
    /// <returns>The info.</returns>
    public static LevelInfo Level(OpenWorldSettings setting, string key = World) =>
        AuthorityKit.Level(key) with { Recipe = CriticalRoomKit.Recipe, DocumentRevision = "r1", OpenWorld = setting };

    /// <summary>The generated height in mm of sample <paramref name="index"/> of <paramref name="chunk"/>.</summary>
    public static int HeightMm(ChunkKey chunk, int index) => (chunk.X * 1000) + (chunk.Z * 100) + index;

    /// <summary>A terrain step output for <paramref name="chunk"/> (65 samples, heights from <see cref="HeightMm"/>, material 0 or 1 by row parity).</summary>
    public static CriticalStepResult Terrain(ChunkKey chunk)
    {
        const int Samples = 65;
        var heights = new int[Samples * Samples];
        for (var i = 0; i < heights.Length; i++)
        {
            heights[i] = HeightMm(chunk, i);
        }

        var min = heights.Min();
        var bytes = new byte[heights.Length * 2];
        var materials = new byte[heights.Length];
        for (var i = 0; i < heights.Length; i++)
        {
            BinaryPrimitives.WriteUInt16LittleEndian(bytes.AsSpan(i * 2), (ushort)(heights[i] - min));
            materials[i] = (byte)(i / Samples % 2);
        }

        var terrain = new TerrainData { Samples = Samples, BaseMm = min, StepMm = 1, Heights = bytes, Materials = materials, MaterialNames = ["grass", "dirt"] };
        return new CriticalStepResult(TerrainStep, "terrain", 1, 7, CriticalPayload.From(terrain), false);
    }

    /// <summary>A Chunk want.</summary>
    public static ChunkWant Want(int x, int z, ChunkDetail detail = ChunkDetail.Full, ChunkPriority priority = ChunkPriority.Now, uint knownRevision = 0, uint knownEditSeq = 0) => new()
    {
        ChunkX = x,
        ChunkZ = z,
        Detail = detail,
        Priority = priority,
        KnownRevision = knownRevision,
        KnownEditSeq = knownEditSeq,
    };

    /// <summary>Posts a <c>ChunkRequest</c> of <paramref name="player"/>.</summary>
    public static void Request(Player player, FakeRoomClient client, params ChunkWant[] wants) =>
        RoomManager.PostToRoom(player, new ChunkRequestCommand(player, client, new ChunkRequest { Wants = wants }));

    /// <summary>Posts a <c>ChunkRelease</c> of <paramref name="player"/>.</summary>
    public static void Release(Player player, params ChunkKey[] chunks) =>
        RoomManager.PostToRoom(player, new ChunkReleaseCommand(player, new ChunkRelease { Chunks = [.. chunks.Select(chunk => new ChunkRef { ChunkX = chunk.X, ChunkZ = chunk.Z })] }));

    /// <summary>Ticks until no slot is Loading (loads post back from other threads).</summary>
    public Task SettleAsync(Room room) =>
        Authority.TickUntilAsync(room, () => room.ChunkSlots.Values.All(slot => slot.State != OpenWorldChunkState.Loading));

    /// <summary>
    /// Ticks, a second of server time apart, until <paramref name="chunk"/>'s slot is gone (a due slot
    /// waits for the next periodic flush and the writer's confirmation), at most 30 s of server time.
    /// </summary>
    /// <returns>True when the slot was evicted.</returns>
    public bool TickUntilEvicted(Room room, ChunkKey chunk)
    {
        for (var second = 0; second <= 30; second++)
        {
            Authority.Tick(room);
            if (!room.ChunkSlots.ContainsKey(chunk))
            {
                return true;
            }

            Authority.Wait(1_000);
        }

        return false;
    }

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Authority.DisposeAsync().ConfigureAwait(false);
        await _services.DisposeAsync().ConfigureAwait(false);
    }
}

/// <summary>Edit ops for Open World tests.</summary>
internal static class OpenWorldOps
{
    /// <summary>A terrain op of <paramref name="chunk"/> adding <paramref name="deltaMm"/> at the given sample indices and painting them.</summary>
    public static EditOperation Terrain(ChunkKey chunk, uint seq, int deltaMm, string material, params int[] indices) =>
        new(chunk, seq, EditOpKind.Terrain, "", "", null, null, new Dictionary<string, byte[]>())
        {
            Terrain = new TerrainEditDelta
            {
                Samples = 65,
                HeightIndices = indices,
                HeightDeltasMm = [.. indices.Select(_ => deltaMm)],
                MaterialIndices = material.Length == 0 ? [] : indices,
                Material = material,
            },
        };

    /// <summary>A place op of a networked Prefab.</summary>
    public static EditOperation Place(ChunkKey chunk, uint seq, string stableId, string prefab, Vector3d position) =>
        new(chunk, seq, EditOpKind.Place, stableId, prefab, position, QuaternionD.Identity, new Dictionary<string, byte[]>());
}
