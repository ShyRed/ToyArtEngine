using System.Text.RegularExpressions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Tests.Gameplay;
using ToyArtEngine.Server.Tests.RoomCritical;
using ToyArtEngine.Server.Tests.TestServer;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.4 and exit criterion 3: <c>EditKitPiece</c> writes one <c>kitPiece</c> op that
/// goes to the Chunk's subscribers in the Tick it is made, removing an empty cell succeeds without
/// an op, invalid cells are TAE8954, Chunks that are not Active are TAE8953, and the C# Kit Piece
/// kinds mirror <c>KIT_PIECE_KINDS</c>.
/// </summary>
public sealed partial class KitPieceEditTests
{
    private static readonly ChunkKey Chunk = new(2, -1);

    internal static KitPieceEdit Edit(int x = 3, int z = 4, string piece = "wall", bool remove = false, string kit = "kit.hedge") => new()
    {
        Kit = kit,
        CellSizeMm = 2000,
        LayerHeightMm = 1000,
        X = x,
        Y = 0,
        Z = z,
        Piece = piece,
        Rotation = 1,
        Remove = remove,
    };

    [Fact]
    public async Task AKitPieceIsAppliedAndBroadcastInTheTickOfTheAction()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();
        var chunks = new FakeOpenWorldChunks().Activate(Chunk);
        room.OpenWorldChunks = chunks;

        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = Chunk.X, ChunkZ = Chunk.Z, Edit = Edit() }, 1);
        room.Tick(1100);

        var result = EngineActions.EditKitPiece.Result.Decode(ResultOf(client, 1)!.Payload);
        Assert.Equal((Chunk.X, Chunk.Z, 1u), (result.Op.ChunkX, result.Op.ChunkZ, result.Op.Seq));
        var (chunk, ops) = Assert.Single(chunks.Broadcasts);
        Assert.Equal(Chunk, chunk);
        var op = Assert.Single(ops);
        Assert.Equal((EditOpKind.KitPiece, "", 1u), (op.Kind, op.StableId, op.Seq));
        Assert.Equal("wall", op.KitPiece!.Piece);
        Assert.Same(op, Assert.Single(room.EditLayers.All));
    }

    [Fact]
    public async Task RuleHandlersPlaceAndRemoveCellsAndAnEmptyCellRemovesToNothing()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (_, _, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(Chunk);
        var cell = new KitPieceCell("kit.hedge", 2, 1, 3, 0, 4, "fence", 2);

        Assert.Null(room.EditLayers.RemoveKitPiece(Chunk, cell));
        var placed = room.EditLayers.PlaceKitPiece(Chunk, cell);
        var removed = room.EditLayers.RemoveKitPiece(Chunk, cell);

        Assert.Equal((1u, 2000, "fence", 2, false), (placed.Seq, placed.KitPiece!.CellSizeMm, placed.KitPiece.Piece, placed.KitPiece.Rotation, placed.KitPiece.Remove));
        Assert.NotNull(removed);
        Assert.True(removed.KitPiece!.Remove);
        Assert.Null(room.EditLayers.RemoveKitPiece(Chunk, cell));
        Assert.Equal(2, room.EditLayers.All.Count);
    }

    [Theory]
    [InlineData(32, 0, "wall", "kit.hedge")] // 32 cells of 2 m reach 64 m: outside the Chunk.
    [InlineData(-1, 0, "wall", "kit.hedge")]
    [InlineData(0, 0, "tower", "kit.hedge")]
    [InlineData(0, 0, "wall", "Hedge")]
    public async Task AnInvalidCellIsTae8954(int x, int z, string piece, string kitName)
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(Chunk);

        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = Chunk.X, ChunkZ = Chunk.Z, Edit = Edit(x, z, piece, kit: kitName) }, 1);
        room.Tick(1100);

        var error = ErrorOf(client, 1);
        Assert.Equal((ToyArtErrorCodes.InvalidEdit, "engine.errors.invalidEdit"), (error.Code, error.Key));
        Assert.Empty(room.EditLayers.All);
    }

    [Fact]
    public async Task AChunkThatIsNotActiveIsTae8953()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().Activate(new ChunkKey(0, 0));

        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = Chunk.X, ChunkZ = Chunk.Z, Edit = Edit() }, 1);
        room.Tick(1100);

        var error = ErrorOf(client, 1);
        Assert.Equal((ToyArtErrorCodes.ChunkNotLoaded, "engine.errors.chunkNotLoaded"), (error.Code, error.Key));
    }

    [Fact]
    public async Task InARoomOnALevelTheLevelsChunkIsEditableWithItsCriticalDataAndEveryMemberGetsTheOp()
    {
        await using var kit = new CriticalRoomKit(configure: WithoutBuildRange);
        kit.Provider.Outputs = [CriticalRoomKit.Step("terrain", "terrain", OpenWorldKitTerrain())];
        var (player, client, room, _) = kit.Authority.Join();
        var (_, otherClient, _, _) = kit.Authority.Join();
        otherClient.Clear();

        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = 0, ChunkZ = 0, Edit = Edit() }, 1);
        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = 1, ChunkZ = 0, Edit = Edit() }, 2);
        kit.Authority.Tick(room);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, ErrorOf(client, 2).Code);
        var live = Assert.Single(otherClient.Messages.OfType<EditOps>());
        Assert.False(live.Full);
        Assert.Equal("wall", Assert.Single(live.Ops).KitPiece!.Piece);
    }

    [Fact]
    public async Task InARoomOnALevelWithoutCriticalDataPlayersCannotPlaceKitPieces()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();

        Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = 0, ChunkZ = 0, Edit = Edit() }, 1);
        room.Tick(1100);

        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, ErrorOf(client, 1).Code);
        Assert.Empty(room.EditLayers.All);
    }

    [Fact]
    public async Task PlayersInARoomOnALevelLeaveAQuarterOfTheChunkToRuleHandlers()
    {
        await using var kit = new CriticalRoomKit(configure: options =>
        {
            WithoutBuildRange(options);
            options.Persistence.MaxEditOpsPerChunk = 16;
            options.OpenWorld.EditsPerSecond = 0;
        });
        kit.Provider.Outputs = [CriticalRoomKit.Step("terrain", "terrain", OpenWorldKitTerrain())];
        var (player, client, room, _) = kit.Authority.Join();

        for (var i = 1; i <= 16; i++)
        {
            Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = 0, ChunkZ = 0, Edit = Edit(remove: i % 2 == 0) }, (uint)i);
            kit.Authority.Tick(room);
        }

        Assert.Equal(12, room.EditLayers.All.Count); // 16 less the reserve of 4.
        Assert.Equal(ToyArtErrorCodes.EditLayerLimit, ErrorOf(client, 13).Code);
        Assert.NotNull(room.EditLayers.PlaceKitPiece(new ChunkKey(0, 0), new KitPieceCell("kit.hedge", 2, 1, 1, 0, 1, "wall"))); // A Rule Handler still may.
    }

    private static TerrainData OpenWorldKitTerrain() => (TerrainData)Hosting.OpenWorldKit.Terrain(new ChunkKey(0, 0)).Payload.Data;

    [Fact]
    public void TheKitPieceKindsMirrorKitPieceKindsOfTheProcgenPackage()
    {
        var source = File.ReadAllText(RepoPaths.Combine("packages/procgen/src/kit/kit_piece_kinds.ts"));
        var block = KindsBlock().Match(source);
        Assert.True(block.Success, "KIT_PIECE_KINDS was not found in kit_piece_kinds.ts");

        var kinds = Quoted().Matches(block.Groups[1].Value).Select(match => match.Groups[1].Value).ToList();

        Assert.Equal(kinds, KitPieceRules.Kinds);
    }

    [GeneratedRegex(@"KIT_PIECE_KINDS\s*=\s*\[(.*?)\]", RegexOptions.Singleline)]
    private static partial Regex KindsBlock();

    [GeneratedRegex("\"([a-zA-Z]+)\"")]
    private static partial Regex Quoted();
}
