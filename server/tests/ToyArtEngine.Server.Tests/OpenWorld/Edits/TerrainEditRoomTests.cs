using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Gameplay;
using ToyArtEngine.Server.Tests.RoomCritical;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.2, §13.3: <c>EditTerrain</c> in an Open World Room writes one op per touched
/// Chunk to its subscribers and later brushes read the summed deltas; a Room on a Level sculpts its
/// Level's Chunk from its Critical Data and sends the ops to every member (M10); an upgraded Chunk's
/// new heights replace the old ones under the same deltas.
/// </summary>
public sealed class TerrainEditRoomTests
{
    private static EditTerrainRequest Flatten(int chunkX, int xMm, int targetMm) => new()
    {
        Mode = TerrainBrushMode.Flatten,
        ChunkX = chunkX,
        ChunkZ = 0,
        XMm = xMm,
        ZMm = 10_000,
        RadiusMm = 2000,
        StrengthMm = 1000,
        TargetMm = targetMm,
        Material = "",
    };

    [Fact]
    public async Task ABrushAcrossABorderWritesTwoOpsAndLaterBrushesSeeTheSum()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);
        room.OpenWorldChunks = chunks;

        Call(player, client, EngineActions.EditTerrain, Flatten(0, 64_000, 2000), 1);
        room.Tick(1100);
        Call(player, client, EngineActions.EditTerrain, Flatten(1, 0, 2000), 2);
        room.Tick(1150);

        var first = EngineActions.EditTerrain.Result.Decode(ResultOf(client, 1)!.Payload);
        Assert.Equal([(0, 1u), (1, 1u)], first.Ops.Select(op => (op.ChunkX, op.Seq)));
        Assert.Equal([new ChunkKey(0, 0), new ChunkKey(1, 0)], chunks.Broadcasts.Take(2).Select(broadcast => broadcast.Chunk));
        var sum = room.ChunkEditLayers.TerrainEdits(new ChunkKey(1, 0))!;
        Assert.Equal(2000, sum.HeightDeltasMm[10 * 65]); // The centre was at the target already: unchanged.
        Assert.Equal(1125 + 492, sum.HeightDeltasMm[(10 * 65) + 1]); // 1 m away: (2000 − 1125) · 0.5625 more.
        Assert.Equal(sum.HeightDeltasMm[10 * 65], room.ChunkEditLayers.TerrainEdits(new ChunkKey(0, 0))!.HeightDeltasMm[(10 * 65) + 64]);
    }

    [Fact]
    public async Task TheCachedSumGrowsWithEachStrokeAndKitPiecesKeepIt()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (_, _, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(1);
        var chunk = new ChunkKey(0, 0);
        var stroke = new ToyArtEngine.Server.Gameplay.Internal.WorldEdits.BrushStroke(TerrainBrushMode.Raise, 10_000, 10_000, 3000, 250, 0, "");

        room.TerrainEdit(stroke);
        var first = room.TerrainEditsOf(chunk);
        room.EditLayers.PlaceKitPiece(chunk, new KitPieceCell("kit.hedge", 2, 1, 3, 0, 4, "fence", 2));
        Assert.Same(first, room.TerrainEditsOf(chunk)); // A Kit Piece op does not touch the terrain sum.

        room.TerrainEdit(stroke with { CenterXMm = 11_000 });
        room.TerrainEdit(stroke with { Mode = TerrainBrushMode.Lower, CenterZMm = 9_000 });
        var incremental = room.TerrainEditsOf(chunk)!;

        var full = ToyArtEngine.Server.Gameplay.Internal.WorldEdits.TerrainEditSums.Sum(room.ChunkEditLayers.Resync(chunk, 0).Ops)!;
        Assert.Equal(full.HeightDeltasMm, incremental.HeightDeltasMm);
        Assert.Equal(250, first!.HeightDeltasMm[(10 * 65) + 10]); // The earlier sum was not changed in place.
    }

    [Fact]
    public async Task ARoomOnALevelSculptsItsLevelsChunkAndEveryMemberGetsTheOps()
    {
        await using var kit = new CriticalRoomKit(configure: WithoutBuildRange);
        kit.Provider.Outputs = [CriticalRoomKit.Step("terrain", "terrain", FlatTerrain())];
        var (player, client, room, _) = kit.Authority.Join();
        var (other, otherClient, _, _) = kit.Authority.Join();
        otherClient.Clear();

        Call(player, client, EngineActions.EditTerrain, Flatten(0, 10_000, 1500), 1);
        Call(player, client, EngineActions.EditTerrain, Flatten(1, 10_000, 1500), 2);
        kit.Authority.Tick(room);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, ErrorOf(client, 2).Code);
        var op = Assert.Single(Assert.Single(otherClient.Messages.OfType<EditOps>()).Ops);
        Assert.Equal((EditOpKind.Terrain, 1500), (op.Kind, op.Terrain!.HeightDeltasMm[Array.IndexOf(op.Terrain.HeightIndices, (10 * 65) + 10)]));
        Assert.Same(other.Room, room);
    }

    [Fact]
    public async Task AnUpgradedChunkKeepsItsDeltasOnTheNewHeights()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (_, _, room) = kit.Join();
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);
        room.OpenWorldChunks = chunks;
        room.EditLayers.Terrain(new TerrainBrush(TerrainBrushMode.Raise, new Vector3d(10, 0, 10), 2, 0.4));
        Assert.Equal(400, room.ChunkEditLayers.TerrainEdits(new ChunkKey(0, 0))!.HeightDeltasMm[(10 * 65) + 10]);

        chunks.Activate(new ChunkKey(0, 0), (_, _) => 1000); // The slot's heights after the upgrade.
        room.Post(new ChunkUpgradedCommand(new ChunkKey(0, 0), 2, new CriticalChunkResult(new ChunkKey(0, 0), "openworld.sample", [], 0, TimeSpan.Zero)));
        room.Tick(1100);
        var flattened = room.EditLayers.Terrain(new TerrainBrush(TerrainBrushMode.Flatten, new Vector3d(10, 0, 10), 0.5, 1, Target: 1.4));

        Assert.Equal(400, room.ChunkEditLayers.TerrainEdits(new ChunkKey(0, 0))!.HeightDeltasMm[(10 * 65) + 10]);
        Assert.Empty(flattened); // 1000 generated + 400 summed is the target already.
    }

    private static TerrainData FlatTerrain() => new()
    {
        Samples = 65,
        BaseMm = 0,
        StepMm = 1,
        Heights = new byte[65 * 65 * 2],
        Materials = new byte[65 * 65],
        MaterialNames = ["grass"],
    };
}
