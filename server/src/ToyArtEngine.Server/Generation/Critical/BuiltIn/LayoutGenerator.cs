using System.Globalization;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// <c>layout@1</c> (PROC-22, M12 contract §8.2): rooms and corridors on a grid centred in the
/// Chunk, walls around every walkable cell and doors where corridors enter rooms.
/// </summary>
internal sealed class LayoutGenerator : ICriticalGenerator
{
    private const string Id = "layout@1";
    private const int ChunkMm = ChunkKey.ChunkSizeM * 1000;

    /// <summary>The longest floorKit and wallKit (<c>LayoutData.floorKit</c>/<c>wallKit</c> hold 128 characters).</summary>
    internal const int MaxKitLength = 128;

    /// <inheritdoc/>
    public string Name => "layout";

    /// <inheritdoc/>
    public int Version => 1;

    /// <inheritdoc/>
    public string Doc => "Rooms joined by corridors on a grid, with walls and doors.";

    /// <inheritdoc/>
    public int DataTag => 201;

    /// <inheritdoc/>
    public IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("columns", CriticalParamKind.Integer, "Grid width in cells.", JsonValueText.Of(24), 4, 128),
        new("rows", CriticalParamKind.Integer, "Grid depth in cells.", JsonValueText.Of(24), 4, 128),
        new("cellSize", CriticalParamKind.Number, "Cell edge; columns · cellSize and rows · cellSize fit in 64 m.", JsonValueText.Of(2), 0.5, 8, "m"),
        new("roomCount", CriticalParamKind.Integer, "Rooms to place (fewer when they do not fit).", JsonValueText.Of(6), 1, 32),
        new("roomMin", CriticalParamKind.Integer, "Smallest room side in cells.", JsonValueText.Of(3), 2, 32),
        new("roomMax", CriticalParamKind.Integer, "Largest room side in cells (at least roomMin).", JsonValueText.Of(7), 2, 32),
        new("loops", CriticalParamKind.Integer, "Extra corridors beyond the spanning tree.", JsonValueText.Of(1), 0, 8),
        new("corridorWidth", CriticalParamKind.Integer, "Corridor width in cells.", JsonValueText.Of(1), 1, 3),
        new("floorHeight", CriticalParamKind.Number, "Floor height.", JsonValueText.Of(0), -100, 100, "m"),
        new("wallHeight", CriticalParamKind.Number, "Wall top above the floor.", new JsonValueText("2.5"), 0.5, 16, "m"),
        new("floorKit", CriticalParamKind.String, "Cosmetic Kit Set for floors (echoed only).", JsonValueText.Of("kit.path")),
        new("wallKit", CriticalParamKind.String, "Cosmetic Kit Set for walls (echoed only).", JsonValueText.Of("kit.hedge")),
    ];

    /// <inheritdoc/>
    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var p = context.Params;
        var columns = p.Integer("columns");
        var rows = p.Integer("rows");
        var cellMm = (int)p.Scaled("cellSize", 1000);
        var roomMin = p.Integer("roomMin");
        var roomMax = p.Integer("roomMax");
        CheckFits(context, columns, rows, cellMm, roomMin, roomMax);

        var random = new SeededRandom(context.Seed);
        var carver = new LayoutCarver(columns, rows);
        carver.PlaceRooms(random, p.Integer("roomCount"), roomMin, roomMax);
        carver.CarveCorridors(random, p.Integer("loops"), p.Integer("corridorWidth"));
        carver.AddDoorsAndWalls();

        return CriticalPayload.From(new LayoutData
        {
            CellMm = cellMm,
            Columns = columns,
            Rows = rows,
            OriginXMm = (ChunkMm - (columns * cellMm)) / 2,
            OriginZMm = (ChunkMm - (rows * cellMm)) / 2,
            FloorMm = (int)p.Scaled("floorHeight", 1000),
            WallHeightMm = (int)p.Scaled("wallHeight", 1000),
            Cells = carver.Cells,
            Rooms = [.. carver.Rooms],
            FloorKit = p.String("floorKit"),
            WallKit = p.String("wallKit"),
        });
    }

    /// <summary>TAE8944 when the grid is larger than the Chunk, roomMin exceeds roomMax or a Kit Set name is longer than <see cref="MaxKitLength"/>.</summary>
    private static void CheckFits(CriticalGenerationContext context, int columns, int rows, int cellMm, int roomMin, int roomMax)
    {
        var problems = new List<string>();
        if ((long)columns * cellMm > ChunkMm)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"columns · cellSize is {columns * (long)cellMm} mm, more than the Chunk's {ChunkMm} mm"));
        }

        if ((long)rows * cellMm > ChunkMm)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"rows · cellSize is {rows * (long)cellMm} mm, more than the Chunk's {ChunkMm} mm"));
        }

        if (roomMin > roomMax)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"roomMin {roomMin} is greater than roomMax {roomMax}"));
        }

        foreach (var kit in new[] { "floorKit", "wallKit" })
        {
            if (context.Params.String(kit).Length > MaxKitLength)
            {
                problems.Add(string.Create(CultureInfo.InvariantCulture, $"{kit} is longer than {MaxKitLength} characters"));
            }
        }

        if (problems.Count > 0)
        {
            throw BuiltInInputs.Invalid(context, Id, problems);
        }
    }
}
