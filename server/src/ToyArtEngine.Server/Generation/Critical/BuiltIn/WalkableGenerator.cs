using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// <c>walkable@1</c> (PROC-23, M16 contract §10.1, ADR 0105): a grid of walkable cells for one
/// Chunk, computed from the earlier terrain, layout and placement outputs of the same Recipe. A cell
/// is 1 when every earlier output it reads allows it (layout cell walkable, slope to each
/// 4-neighbour within <c>maxSlopeDeg</c>, outside every blocking proxy grown by the agent radius),
/// else 0. Integer math only (ADR 0082).
/// </summary>
internal sealed class WalkableGenerator : ICriticalGenerator
{
    /// <summary>The cell value of a walkable cell (2–255 are reserved for costs).</summary>
    public const byte Walkable = 1;

    /// <summary>The cell value of a blocked cell.</summary>
    public const byte Blocked = 0;

    private const int ChunkMm = ChunkKey.ChunkSizeM * 1000;

    /// <inheritdoc/>
    public string Name => "walkable";

    /// <inheritdoc/>
    public int Version => 1;

    /// <inheritdoc/>
    public string Doc => "A walkable grid for pathfinding from the earlier terrain slope, layout cells and placement proxies.";

    /// <inheritdoc/>
    public int DataTag => 203;

    /// <inheritdoc/>
    public IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("cellSizeMm", CriticalParamKind.Integer, "Cell edge in millimetres; the grid has ceil(64 m / cell) cells per side.", JsonValueText.Of(500), 250, 2000),
        new("maxSlopeDeg", CriticalParamKind.Integer, "Steepest walkable slope between neighbouring cells, in degrees.", JsonValueText.Of(40), 0, 60),
        new("agentRadiusMm", CriticalParamKind.Integer, "How far an agent's centre stays from a proxy footprint, in millimetres.", JsonValueText.Of(300), 0, 2000),
        new("clearanceMm", CriticalParamKind.Integer, "Height above the ground a proxy must leave free, in millimetres.", JsonValueText.Of(1800), 0, 4000),
    ];

    /// <summary>Cells per side of a grid with the given cell size: <c>ceil(64000 / cellSizeMm)</c>.</summary>
    /// <param name="cellSizeMm">The cell edge in millimetres (&gt; 0).</param>
    /// <returns>The cells per side.</returns>
    public static int CellsPerSide(int cellSizeMm) => (int)BuiltInMath.CeilDiv(ChunkMm, cellSizeMm);

    /// <summary>Chunk-local millimetres of the centre of cell <paramref name="index"/>.</summary>
    /// <param name="index">The column or row.</param>
    /// <param name="cellSizeMm">The cell edge in millimetres.</param>
    /// <returns>The centre coordinate.</returns>
    public static long CellCentreMm(int index, int cellSizeMm) => ((long)index * cellSizeMm) + (cellSizeMm / 2);

    /// <inheritdoc/>
    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var p = context.Params;
        var cellMm = p.Integer("cellSizeMm");
        var side = CellsPerSide(cellMm);
        var grid = new WalkableGrid(side, cellMm, new byte[side * side]);
        Array.Fill(grid.Cells, Walkable);

        foreach (var layout in context.EarlierOfType<LayoutData>())
        {
            context.Cancellation.ThrowIfCancellationRequested();
            WalkableRules.ApplyLayout(grid, layout);
        }

        // The first terrain (in step id order) is the ground that proxy clearance is measured from.
        int[]? groundMm = null;
        foreach (var terrain in context.EarlierOfType<TerrainData>())
        {
            context.Cancellation.ThrowIfCancellationRequested();
            var heights = WalkableRules.CellHeightsMm(grid, terrain);
            groundMm ??= heights;
            WalkableRules.ApplySlope(grid, heights, p.Integer("maxSlopeDeg"));
        }

        foreach (var placements in context.EarlierOfType<PlacementData>())
        {
            context.Cancellation.ThrowIfCancellationRequested();
            WalkableRules.ApplyProxies(grid, placements, groundMm, p.Integer("agentRadiusMm"), p.Integer("clearanceMm"));
        }

        return CriticalPayload.From(new WalkableData { CellSizeMm = cellMm, Width = side, Depth = side, Cells = grid.Cells });
    }
}
