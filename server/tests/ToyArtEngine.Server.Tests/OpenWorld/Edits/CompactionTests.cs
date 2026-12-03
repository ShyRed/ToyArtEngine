using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Gameplay;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.5 (PROC-31, ADR 0089) and exit criterion 3: the fold rules, a compaction after
/// every 256 new ops of a Chunk that the writer confirms before the Room swaps it in, resync from
/// the client's last seq (incremental) or with the whole layer (reset), and a failed write
/// (TAE8957) that keeps the unfolded layer and retries.
/// </summary>
public sealed class CompactionTests
{
    private static readonly ChunkKey Chunk = new(0, 0);
    private static readonly IReadOnlyDictionary<string, byte[]> None = new Dictionary<string, byte[]>();

    private static EditOperation Op(uint seq, EditOpKind kind, string stableId = "", IReadOnlyDictionary<string, byte[]>? components = null) =>
        new(Chunk, seq, kind, stableId, kind == EditOpKind.Place ? "prefab.crate" : "", kind == EditOpKind.Place ? new Vector3d(1, 0, 1) : null, null, components ?? None);

    private static EditOperation Terrain(uint seq, int index, int delta, string material = "", params int[] painted) => Op(seq, EditOpKind.Terrain) with
    {
        Terrain = new TerrainEditDelta { Samples = 65, HeightIndices = delta == 0 ? [] : [index], HeightDeltasMm = delta == 0 ? [] : [delta], MaterialIndices = painted, Material = material },
    };

    private static EditOperation Kit(uint seq, int x, string piece, bool remove = false) => Op(seq, EditOpKind.KitPiece) with
    {
        KitPiece = KitPieceEditTests.Edit(x: x, piece: piece, remove: remove),
    };

    [Fact]
    public void FoldingDropsPlaceRemovePairsMergesModifiesSumsTerrainAndKeepsTheLastKitPiecePerCell()
    {
        EditOperation[] ops =
        [
            Op(1, EditOpKind.Place, "crate-a"),
            Op(2, EditOpKind.Modify, "crate-a", new Dictionary<string, byte[]> { ["windUp"] = [1] }),
            Op(3, EditOpKind.Place, "crate-b"),
            Op(4, EditOpKind.Modify, "crate-b", new Dictionary<string, byte[]> { ["windUp"] = [2] }),
            Op(5, EditOpKind.Modify, "crate-b", new Dictionary<string, byte[]> { ["windUp"] = [3], ["paint"] = [4] }),
            Op(6, EditOpKind.Remove, "crate-a"),
            Op(7, EditOpKind.Modify, "lamp-1", new Dictionary<string, byte[]> { ["light"] = [1] }),
            Op(8, EditOpKind.Modify, "lamp-1", new Dictionary<string, byte[]> { ["light"] = [2] }),
            Op(9, EditOpKind.Modify, "tree-1", new Dictionary<string, byte[]> { ["leaves"] = [1] }),
            Op(10, EditOpKind.Remove, "tree-1"),
            Terrain(11, index: 100, delta: 500),
            Terrain(12, index: 100, delta: -200, material: "moss", 100, 101),
            Terrain(13, index: 7, delta: 300, material: "sand", 101),
            Kit(14, x: 1, piece: "wall"),
            Kit(15, x: 1, piece: "fence"),
            Kit(16, x: 2, piece: "floor"),
            Kit(17, x: 2, piece: "floor", remove: true),
        ];

        var folded = EditLayerCompaction.Fold(ops);

        Assert.Equal(folded.Select(op => op.Seq).Order(), folded.Select(op => op.Seq));
        var crateB = Assert.Single(folded, op => op.StableId == "crate-b");
        Assert.Equal((3u, EditOpKind.Place), (crateB.Seq, crateB.Kind));
        Assert.Equal([3], crateB.Components["windUp"]);
        Assert.Equal([4], crateB.Components["paint"]);
        Assert.DoesNotContain(folded, op => op.StableId == "crate-a");
        var lamp = Assert.Single(folded, op => op.StableId == "lamp-1");
        Assert.Equal((7u, (byte)2), (lamp.Seq, lamp.Components["light"][0]));
        var tree = Assert.Single(folded, op => op.StableId == "tree-1");
        Assert.Equal((10u, EditOpKind.Remove), (tree.Seq, tree.Kind));
        var cell = Assert.Single(folded, op => op.Kind == EditOpKind.KitPiece);
        Assert.Equal((15u, "fence"), (cell.Seq, cell.KitPiece!.Piece));

        var terrain = folded.Where(op => op.Kind == EditOpKind.Terrain).ToList();
        Assert.Equal([12u, 13u], terrain.Select(op => op.Seq)); // Two materials: the two latest terrain seqs.
        var before = TerrainEditSums.Sum(ops)!;
        var after = TerrainEditSums.Sum(folded)!;
        Assert.Equal(before.HeightDeltasMm, after.HeightDeltasMm);
        Assert.Equal(before.Paint.OrderBy(entry => entry.Key), after.Paint.OrderBy(entry => entry.Key));
        Assert.Equal(300, after.HeightDeltasMm[100]);
        Assert.Equal("sand", after.Paint[101]);
    }

    [Fact]
    public void TerrainThatCancelsOutFoldsToNothing()
    {
        Assert.Empty(EditLayerCompaction.Fold([Terrain(1, 5, 400), Terrain(2, 5, -400)]));
    }

    [Fact]
    public async Task TwoHundredFiftySixOpsAreFoldedOnceTheWriterConfirmsAndResyncFollowsCompactedThrough()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(Chunk);
        var cell = new KitPieceCell("kit.hedge", 2, 1, 3, 0, 4);
        for (var i = 0; i < 256; i++)
        {
            room.EditLayers.PlaceKitPiece(Chunk, cell with { Piece = i % 2 == 0 ? "wall" : "fence" });
        }

        room.Tick(nowMs += 50); // Due: flush, then the compaction batch.
        Assert.Equal(256, room.EditLayers.All.Count); // Not swapped in before the writer confirmed.
        room.Tick(nowMs += 50);

        Assert.Equal(1, room.Compactions);
        var compaction = Assert.Single(writer.Batches.SelectMany(batch => batch.Compactions));
        Assert.Equal((256u, 256u, 1), (compaction.LastSeq, compaction.CompactedThrough, compaction.Ops.Count));
        Assert.Contains(writer.Batches, batch => batch.EditOps.Count == 256 && batch.Id < writer.Batches.Single(b => b.Compactions.Count > 0).Id);
        var survivor = Assert.Single(room.EditLayers.All);
        Assert.Equal((256u, "fence"), (survivor.Seq, survivor.KitPiece!.Piece));

        var layers = room.ChunkEditLayers;
        Assert.Equal(256u, layers.LastSeq(Chunk));
        var upToDate = layers.Resync(Chunk, 256);
        Assert.Equal((false, 256u, 256u, 256u, 0), (upToDate.Reset, upToDate.FromSeq, upToDate.LastSeq, upToDate.CompactedThrough, upToDate.Ops.Count));
        var stale = layers.Resync(Chunk, 100);
        Assert.Equal((true, 0u, 1), (stale.Reset, stale.FromSeq, stale.Ops.Count));

        var next = room.EditLayers.PlaceKitPiece(Chunk, cell with { X = 5 });
        Assert.Equal(257u, next.Seq);
        var incremental = layers.Resync(Chunk, 256);
        Assert.False(incremental.Reset);
        Assert.Equal([257u], incremental.Ops.Select(op => op.Seq));
        Assert.True(layers.Resync(Chunk, 300).Reset); // A client ahead of the server (lost unflushed ops) starts over.
    }

    [Fact]
    public async Task AFailedCompactionWriteKeepsTheUnfoldedLayerAndRetriesAfterTheFlushInterval()
    {
        var writer = new RecordingWriter();
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(Chunk);
        for (var i = 0; i < 256; i++)
        {
            room.EditLayers.PlaceKitPiece(Chunk, new KitPieceCell("kit.hedge", 2, 1, i % 8, 0, 0, "wall"));
        }

        room.Tick(nowMs += 50);
        var compaction = Assert.Single(writer.Batches, batch => batch.Compactions.Count > 0);
        foreach (var batch in writer.Batches)
        {
            RecordingWriter.Complete(batch, succeeded: !ReferenceEquals(batch, compaction));
        }

        room.Tick(nowMs += 50);

        Assert.Equal(0, room.Compactions);
        Assert.Equal(256, room.EditLayers.All.Count);
        Assert.Equal(0u, room.ChunkEditLayers.Resync(Chunk, 0).CompactedThrough);
        Assert.Contains(kit.Logs.Lines, line => line.Message.Contains(ToyArtErrorCodes.EditCompactionFailed, StringComparison.Ordinal));

        room.Tick(nowMs += 50);
        Assert.Single(writer.Batches, batch => batch.Compactions.Count > 0); // Not before the flush interval.
        room.Tick(nowMs += kit.Settings.FlushIntervalMs);
        var retry = writer.Batches.Last(batch => batch.Compactions.Count > 0);
        Assert.NotSame(compaction, retry);
        RecordingWriter.Complete(retry, succeeded: true);
        room.Tick(nowMs += 50);

        Assert.Equal(1, room.Compactions);
        Assert.Equal(8, room.EditLayers.All.Count); // The last op of each of the eight cells.
    }

    [Fact]
    public async Task WithoutPersistenceTheFoldAppliesAtOnceAndRoomsOnLevelsNeverCompact()
    {
        await using var kit = new GameplayTestKit(configure: options => options.OpenWorld.CompactEvery = 16);
        var (_, _, room) = kit.Join();
        for (var i = 0; i < 20; i++)
        {
            room.EditLayers.PlaceKitPiece(Chunk, new KitPieceCell("kit.hedge", 2, 1, 1, 0, 1, i % 2 == 0 ? "wall" : "fence"));
        }

        room.Tick(1100);
        Assert.Equal(20, room.EditLayers.All.Count); // A Room on a Level (no Chunk slots): M12 behaviour.

        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(Chunk);
        room.Tick(1150);

        Assert.Equal(1, room.Compactions);
        Assert.Equal(20u, Assert.Single(room.EditLayers.All).Seq);
    }
}
