using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.Storage;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.6 and exit criterion 3: terrain and Kit Piece ops are stored in
/// <c>edit_ops.components</c> under <c>$terrain</c>/<c>$kitPiece</c>, a Chunk loads alone with its
/// <c>edit_chunks</c> row, a compaction replaces the Chunk's rows in one transaction, and a Room
/// that loads the stored Chunk after a restart resyncs clients with the same layer.
/// </summary>
public sealed class EditPersistenceTests
{
    private const string WorldId = "level.open-world";
    private static readonly ChunkKey Chunk = new(2, -1);
    private static readonly DateTimeOffset Now = new(2026, 12, 3, 10, 0, 0, TimeSpan.Zero);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static TempDatabase Migrated()
    {
        var temp = new TempDatabase();
        temp.Runner().Run();
        return temp;
    }

    private static DatabaseWorldStore Store(TempDatabase temp) =>
        new(new EditOpRepository(temp.Database), new WorldEntityRepository(temp.Database), new EditChunkRepository(temp.Database));

    private static Task CommitAsync(TempDatabase temp, IReadOnlyList<EditOperation> ops, params ChunkCompaction[] compactions) =>
        new PersistenceCommitter(temp.Database).CommitAsync(
            new PersistenceBatch(PersistenceBatch.NextId(), WorldId, [], [], ops, [], null) { Compactions = compactions }, Now, Token);

    private static EditOperation Terrain(uint seq) => new(Chunk, seq, EditOpKind.Terrain, "", "", null, null, new Dictionary<string, byte[]>())
    {
        Terrain = new TerrainEditDelta { Samples = 65, HeightIndices = [3, 70], HeightDeltasMm = [250, -40], MaterialIndices = [70], Material = "moss" },
    };

    private static EditOperation KitPiece(uint seq, string piece = "wall") => new(Chunk, seq, EditOpKind.KitPiece, "", "", null, null, new Dictionary<string, byte[]>())
    {
        KitPiece = KitPieceEditTests.Edit(piece: piece),
    };

    [Fact]
    public async Task AnOpenWorldBatchFailsInsteadOfReplacingAStoredOp()
    {
        using var temp = Migrated();
        await CommitAsync(temp, [Terrain(1)]);
        var batch = new PersistenceBatch(PersistenceBatch.NextId(), WorldId, [], [], [KitPiece(1)], [], null) { StrictEditSeqs = true };

        await Assert.ThrowsAnyAsync<Exception>(() => new PersistenceCommitter(temp.Database).CommitAsync(batch, Now, Token));

        Assert.Equal(EditOpKind.Terrain, Assert.Single((await Store(temp).LoadChunkAsync(WorldId, Chunk, Token)).Ops).Kind);
    }

    [Fact]
    public async Task AFirstLoadReservesSeqsAndReadsTheStatesOfItsPlacedEntitiesWhereverTheyAreFiled()
    {
        using var temp = Migrated();
        var place = new EditOperation(Chunk, 2, EditOpKind.Place, "crate-1", "prefab.crate", new Vector3d(130, 0, -10), QuaternionD.Identity, new Dictionary<string, byte[]>());
        await CommitAsync(temp, [Terrain(1), place]);
        var moved = new PersistedEntity("crate-1", "prefab.crate", new ChunkKey(5, 5), new Vector3d(330, 0, 330), QuaternionD.Identity, new Dictionary<string, byte[]>());
        var lamp = new PersistedEntity("lamp-1", "prefab.lamp", new ChunkKey(6, 6), new Vector3d(400, 0, 400), QuaternionD.Identity, new Dictionary<string, byte[]>());
        await new PersistenceCommitter(temp.Database).CommitAsync(new PersistenceBatch(PersistenceBatch.NextId(), WorldId, [moved, lamp], [], [], [], null), Now, Token);

        var loaded = await Store(temp).LoadChunkAsync(WorldId, Chunk, new ChunkLoadOptions(["lamp-1"], ReserveSeqs: true), Token);
        var again = await Store(temp).LoadChunkAsync(WorldId, Chunk, Token);

        Assert.Equal(2 + ChunkStoreData.ReservedSeqGap, loaded.Info.LastSeq);
        Assert.Equal(2 + ChunkStoreData.ReservedSeqGap, again.Info.LastSeq); // Stored: a crash cannot hand out the skipped seqs again.
        Assert.Equal(["crate-1", "lamp-1"], loaded.Entities.Select(entity => entity.StableId).Order(StringComparer.Ordinal));
        Assert.Equal("crate-1", Assert.Single(again.Entities).StableId); // Placed by the Chunk: always read.
    }

    [Fact]
    public async Task TerrainAndKitPieceOpsRoundTripThroughTheChunkLoad()
    {
        using var temp = Migrated();
        var place = new EditOperation(Chunk, 3, EditOpKind.Place, "crate-1", "prefab.crate", new Vector3d(130, 0, -10), QuaternionD.Identity, new Dictionary<string, byte[]> { ["windUp"] = [7] });
        await CommitAsync(temp, [Terrain(1), KitPiece(2), place]);
        await CommitAsync(temp, [new EditOperation(new ChunkKey(0, 0), 1, EditOpKind.Remove, "lamp-1", "", null, null, new Dictionary<string, byte[]>())]);

        var loaded = await Store(temp).LoadChunkAsync(WorldId, Chunk, Token);

        Assert.Equal([1u, 2u, 3u], loaded.Ops.Select(op => op.Seq));
        var terrain = loaded.Ops[0].Terrain!;
        Assert.Equal([3, 70], terrain.HeightIndices);
        Assert.Equal([250, -40], terrain.HeightDeltasMm);
        Assert.Equal([70], terrain.MaterialIndices);
        Assert.Equal("moss", terrain.Material);
        Assert.Empty(loaded.Ops[0].Components); // The reserved entry is not a Component.
        Assert.Equal(("wall", 2000, 1), (loaded.Ops[1].KitPiece!.Piece, loaded.Ops[1].KitPiece!.CellSizeMm, loaded.Ops[1].KitPiece!.Rotation));
        Assert.Equal([7], loaded.Ops[2].Components["windUp"]);
        Assert.Null(loaded.Ops[2].Terrain);
        Assert.Equal(new EditChunkInfo(3, 0, 3), loaded.Info);
        Assert.Equal(1u, loaded.Revision);
        var row = await new EditChunkRepository(temp.Database).GetAsync(WorldId, Chunk, Token);
        Assert.Equal(new EditChunkRow(Chunk, 3, 0, 3, 1), row);
        Assert.Single((await Store(temp).LoadChunkAsync(WorldId, new ChunkKey(0, 0), Token)).Ops);
        Assert.Empty((await Store(temp).LoadChunkAsync(WorldId, new ChunkKey(9, 9), Token)).Ops);
    }

    [Fact]
    public async Task ACompactionReplacesTheChunksRowsAndRecordsCompactedThrough()
    {
        using var temp = Migrated();
        await CommitAsync(temp, [KitPiece(1), KitPiece(2, "fence"), KitPiece(3, "floor"), Terrain(4)]);

        await CommitAsync(temp, [KitPiece(5, "ramp")], new ChunkCompaction(Chunk, [KitPiece(5, "ramp"), Terrain(4)], 5, 5));

        var loaded = await Store(temp).LoadChunkAsync(WorldId, Chunk, Token);
        Assert.Equal([4u, 5u], loaded.Ops.Select(op => op.Seq));
        Assert.Equal(new EditChunkInfo(5, 5, 2), loaded.Info);

        // A later op after a compaction whose last op was folded away keeps counting from last_seq.
        await CommitAsync(temp, [KitPiece(6)], new ChunkCompaction(Chunk, [Terrain(4)], 6, 6));
        Assert.Equal(new EditChunkInfo(6, 6, 1), (await Store(temp).LoadChunkAsync(WorldId, Chunk, Token)).Info);
    }

    [Fact]
    public async Task EditsSurviveARestartAndResyncTheSameLayer()
    {
        using var temp = Migrated();
        var writer = new RecordingWriter { AutoComplete = true };
        EditOperation[] made;
        await using (var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer)))
        {
            var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
            room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(3);
            room.EditLayers.Terrain(new TerrainBrush(TerrainBrushMode.Raise, new Vector3d((Chunk.X * 64) + 10, 0, (Chunk.Z * 64) + 10), 3, 0.5));
            room.EditLayers.PlaceKitPiece(Chunk, new KitPieceCell("kit.hedge", 2, 1, 1, 0, 1, "wall"));
            made = [.. room.EditLayers.All.Where(op => op.Chunk == Chunk)];
            room.FlushPersistence();
            room.Tick(nowMs + 50);
        }

        foreach (var batch in writer.Batches)
        {
            await new PersistenceCommitter(temp.Database).CommitAsync(batch with { WorldId = WorldId }, Now, Token);
        }

        var stored = await Store(temp).LoadChunkAsync(WorldId, Chunk, Token);
        await using var restarted = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter()));
        var (fresh, _, _, _) = await PersistenceTestKit.JoinPlacedAsync(restarted);
        fresh.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(3);
        fresh.ChunkEditLayers.Load(Chunk, stored.Ops, stored.Info);

        var reply = fresh.ChunkEditLayers.Resync(Chunk, 0);
        Assert.Equal(made.Select(op => (op.Seq, op.Kind)), reply.Ops.Select(op => (op.Seq, op.Kind)));
        Assert.Equal(made[0].Terrain!.HeightDeltasMm, reply.Ops[0].Terrain!.HeightDeltasMm);
        Assert.Equal(made[1].KitPiece!.Piece, reply.Ops[1].KitPiece!.Piece);
        Assert.Equal(2u, fresh.ChunkEditLayers.LastSeq(Chunk));
        Assert.Equal(made[0].Terrain!.HeightDeltasMm.Max(), fresh.ChunkEditLayers.TerrainEdits(Chunk)!.HeightDeltasMm.Max());
        Assert.Equal(3u, fresh.EditLayers.PlaceKitPiece(Chunk, new KitPieceCell("kit.hedge", 2, 1, 2, 0, 1)).Seq);
    }

    [Fact]
    public async Task TheRowsOfAfter0004StayReadableThroughTheRepositories()
    {
        using var temp = new TempDatabase();
        temp.Execute(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "Database", "after-0004.sql")));
        temp.Runner().Run();

        var loaded = await Store(temp).LoadChunkAsync(WorldId, Chunk, Token);
        var pins = new GeneratorPinRepository(temp.Database);

        var op = Assert.Single(loaded.Ops);
        Assert.Equal((EditOpKind.KitPiece, "kit.hedge", "auto", 1000, 2, 3, false), (op.Kind, op.KitPiece!.Kit, op.KitPiece.Piece, op.KitPiece.CellSizeMm, op.KitPiece.X, op.KitPiece.Z, op.KitPiece.Remove));
        Assert.Equal(new EditChunkInfo(3, 2, 1), loaded.Info);
        Assert.Equal(2u, loaded.Revision);
        Assert.Equal(new WorldGeneratorPin("terrain", "terrain", 1), Assert.Single(await pins.ListWorldAsync(WorldId, Token)));
        Assert.Equal(2, (await pins.GetChunkPinsAsync(WorldId, Chunk, Token))["terrain"].Version);
    }
}
