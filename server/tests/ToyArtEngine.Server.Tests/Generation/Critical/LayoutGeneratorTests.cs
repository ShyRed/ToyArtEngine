using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>PROC-22, M12 contract §8.2: <c>layout@1</c> rooms, corridors, doors and walls.</summary>
public sealed class LayoutGeneratorTests
{
    private static readonly LayoutGenerator Generator = new();

    public static TheoryData<uint, string> Layouts => new()
    {
        { 0, "{}" },
        { 1, "{}" },
        { 42, "{}" },
        { 4294967295, "{}" },
        { 7, """{ "columns": 32, "rows": 20, "cellSize": 1.5, "roomCount": 10, "loops": 3, "corridorWidth": 2 }""" },
        { 9, """{ "columns": 8, "rows": 8, "cellSize": 8, "roomCount": 2, "roomMin": 2, "roomMax": 3, "corridorWidth": 3 }""" },
        { 11, """{ "columns": 128, "rows": 128, "cellSize": 0.5, "roomCount": 32, "roomMin": 2, "roomMax": 12, "loops": 8 }""" },
    };

    [Theory]
    [MemberData(nameof(Layouts))]
    public void EveryRoomIsReachableThroughWalkableCells(uint seed, string parameters)
    {
        var layout = Run(seed, parameters);
        var reached = Flood(layout, Centre(layout.Rooms[0]));

        foreach (var room in layout.Rooms)
        {
            var (column, row) = Centre(room);
            Assert.True(reached[(row * layout.Columns) + column], $"room {room.Id} is not reachable from room 0");
        }

        for (var index = 0; index < layout.Cells.Length; index++)
        {
            Assert.True(!LayoutCells.IsWalkable(layout.Cells[index]) || reached[index], $"walkable cell {index} is cut off");
        }
    }

    [Theory]
    [MemberData(nameof(Layouts))]
    public void WallsEncloseEveryWalkableCell(uint seed, string parameters)
    {
        var layout = Run(seed, parameters);

        for (var row = 0; row < layout.Rows; row++)
        {
            for (var column = 0; column < layout.Columns; column++)
            {
                if (!LayoutCells.IsWalkable(layout.Cells[(row * layout.Columns) + column]))
                {
                    continue;
                }

                Assert.InRange(column, 1, layout.Columns - 2);
                Assert.InRange(row, 1, layout.Rows - 2);
                for (var dz = -1; dz <= 1; dz++)
                {
                    for (var dx = -1; dx <= 1; dx++)
                    {
                        Assert.NotEqual(LayoutCells.Empty, layout.Cells[((row + dz) * layout.Columns) + column + dx]);
                    }
                }
            }
        }
    }

    [Theory]
    [MemberData(nameof(Layouts))]
    public void RoomsDoorsAndKindsFollowTheContract(uint seed, string parameters)
    {
        var layout = Run(seed, parameters);

        Assert.Equal("start", layout.Rooms[0].Kind);
        Assert.Equal(layout.Rooms.Length > 1 ? 1 : 0, layout.Rooms.Count(room => room.Kind == "end"));
        Assert.Equal(Enumerable.Range(0, layout.Rooms.Length), layout.Rooms.Select(room => room.Id));
        foreach (var room in layout.Rooms)
        {
            for (var row = room.Z; row < room.Z + room.Depth; row++)
            {
                for (var column = room.X; column < room.X + room.Width; column++)
                {
                    Assert.Equal(LayoutCells.Floor, layout.Cells[(row * layout.Columns) + column]);
                }
            }
        }

        for (var index = 0; index < layout.Cells.Length; index++)
        {
            if (layout.Cells[index] == LayoutCells.Door)
            {
                var (column, row) = (index % layout.Columns, index / layout.Columns);
                Assert.True(
                    new[] { (1, 0), (-1, 0), (0, 1), (0, -1) }.Any(step => layout.Cells[((row + step.Item2) * layout.Columns) + column + step.Item1] == LayoutCells.Floor),
                    $"door {index} is not next to a room");
            }
        }

        Assert.Empty(CriticalOutputValidator.Problems(layout));
    }

    [Fact]
    public void TheGridIsCentredInTheChunkAndEchoesItsKitSets()
    {
        var layout = Run(3, """{ "columns": 20, "rows": 10, "cellSize": 2.5, "floorHeight": 1.25, "wallHeight": 3, "floorKit": "kit.wood-floor" }""");

        Assert.Equal(2500, layout.CellMm);
        Assert.Equal((64000 - 50000) / 2, layout.OriginXMm);
        Assert.Equal((64000 - 25000) / 2, layout.OriginZMm);
        Assert.Equal(1250, layout.FloorMm);
        Assert.Equal(3000, layout.WallHeightMm);
        Assert.Equal("kit.wood-floor", layout.FloorKit);
        Assert.Equal("kit.hedge", layout.WallKit);
        Assert.Equal(200, layout.Cells.Length);
    }

    [Fact]
    public void AGridLargerThanTheChunkOrInvertedRoomSizesAreTae8944()
    {
        var error = Assert.Throws<CriticalGenerationException>(() => Run(1, """{ "columns": 128, "rows": 100, "cellSize": 1, "roomMin": 9, "roomMax": 4 }"""));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("columns · cellSize", error.Message, StringComparison.Ordinal);
        Assert.Contains("rows · cellSize", error.Message, StringComparison.Ordinal);
        Assert.Contains("roomMin 9", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void KitSetNamesLongerThanLayoutDataHoldsAreTae8944()
    {
        var kit = new string('k', 200);

        var error = Assert.Throws<CriticalGenerationException>(() => Run(1, $$"""{ "floorKit": "{{kit}}", "wallKit": "{{kit}}" }"""));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("floorKit is longer than 128 characters", error.Message, StringComparison.Ordinal);
        Assert.Contains("wallKit is longer than 128 characters", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void TheSameInputsGiveTheSameBytesAndAnotherSeedDiffers()
    {
        var first = CriticalHarness.Run(Generator, 5, new ChunkKey(2, -4), "layout");
        var again = CriticalHarness.Run(Generator, 5, new ChunkKey(2, -4), "layout");
        var other = CriticalHarness.Run(Generator, 6, new ChunkKey(2, -4), "layout");

        Assert.Equal(first.Hash, again.Hash);
        Assert.NotEqual(first.Hash, other.Hash);
    }

    private static LayoutData Run(uint seed, string parameters) =>
        CriticalHarness.Run(Generator, seed, new ChunkKey(0, 0), "layout", parameters).As<LayoutData>();

    private static (int Column, int Row) Centre(LayoutRoom room) => (room.X + (room.Width / 2), room.Z + (room.Depth / 2));

    private static bool[] Flood(LayoutData layout, (int Column, int Row) start)
    {
        var reached = new bool[layout.Cells.Length];
        var queue = new Queue<(int Column, int Row)>([start]);
        reached[(start.Row * layout.Columns) + start.Column] = true;
        while (queue.TryDequeue(out var cell))
        {
            foreach (var (dx, dz) in new[] { (1, 0), (-1, 0), (0, 1), (0, -1) })
            {
                var (column, row) = (cell.Column + dx, cell.Row + dz);
                var index = (row * layout.Columns) + column;
                if (column >= 0 && row >= 0 && column < layout.Columns && row < layout.Rows && !reached[index] && LayoutCells.IsWalkable(layout.Cells[index]))
                {
                    reached[index] = true;
                    queue.Enqueue((column, row));
                }
            }
        }

        return reached;
    }
}
