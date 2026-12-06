using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>A square grid being computed: <paramref name="Side"/>² cells, row-major (x fastest).</summary>
/// <param name="Side">Cells per side.</param>
/// <param name="CellMm">The cell edge in millimetres.</param>
/// <param name="Cells">The cell values.</param>
internal sealed record WalkableGrid(int Side, int CellMm, byte[] Cells);

/// <summary>
/// The three rules of <c>walkable@1</c> (M16 contract §10.1). Each one only ever blocks cells, so
/// the order they run in does not change the result. Integer math only (ADR 0082).
/// </summary>
internal static class WalkableRules
{
    /// <summary>The scale of <see cref="TangentMicros"/>: tan(1°) is 17455 / 1 000 000.</summary>
    public const long TangentScale = 1_000_000;

    private const int ChunkMm = ChunkKey.ChunkSizeM * 1000;

    /// <summary>
    /// <c>round(tan(d°) · 1 000 000)</c> for d = 0..60, so slope checks never touch floating point.
    /// </summary>
    public static readonly IReadOnlyList<long> TangentMicros =
    [
        0, 17455, 34921, 52408, 69927, 87489, 105104, 122785, 140541, 158384,
        176327, 194380, 212557, 230868, 249328, 267949, 286745, 305731, 324920, 344328,
        363970, 383864, 404026, 424475, 445229, 466308, 487733, 509525, 531709, 554309,
        577350, 600861, 624869, 649408, 674509, 700208, 726543, 753554, 781286, 809784,
        839100, 869287, 900404, 932515, 965689, 1000000, 1035530, 1072369, 1110613, 1150368,
        1191754, 1234897, 1279942, 1327045, 1376382, 1428148, 1482561, 1539865, 1600335, 1664279,
        1732051,
    ];

    /// <summary>Blocks every cell whose centre is not on a walkable layout cell (floor, corridor, door).</summary>
    /// <param name="grid">The grid.</param>
    /// <param name="layout">A layout output.</param>
    public static void ApplyLayout(WalkableGrid grid, LayoutData layout)
    {
        for (var row = 0; row < grid.Side; row++)
        {
            var zMm = WalkableGenerator.CellCentreMm(row, grid.CellMm);
            for (var column = 0; column < grid.Side; column++)
            {
                if (!LayoutCells.IsWalkable(LayoutCells.At(layout, WalkableGenerator.CellCentreMm(column, grid.CellMm), zMm)))
                {
                    grid.Cells[(row * grid.Side) + column] = WalkableGenerator.Blocked;
                }
            }
        }
    }

    /// <summary>The terrain height under every cell centre in millimetres (bilinear, clamped to the Chunk).</summary>
    /// <param name="grid">The grid.</param>
    /// <param name="terrain">A terrain output.</param>
    /// <returns>Side² heights, row-major.</returns>
    public static int[] CellHeightsMm(WalkableGrid grid, TerrainData terrain)
    {
        var samples = PlacementsGenerator.HeightsMm(terrain);
        var heights = new int[grid.Side * grid.Side];
        for (var row = 0; row < grid.Side; row++)
        {
            var zMm = WalkableGenerator.CellCentreMm(row, grid.CellMm);
            for (var column = 0; column < grid.Side; column++)
            {
                heights[(row * grid.Side) + column] = IntGeometry.SampleHeightMm(
                    samples, terrain.Samples, ChunkMm, WalkableGenerator.CellCentreMm(column, grid.CellMm), zMm);
            }
        }

        return heights;
    }

    /// <summary>
    /// Blocks both cells of every 4-neighbour pair inside the grid whose height difference exceeds
    /// <c>cellSize · tan(maxSlopeDeg)</c>.
    /// </summary>
    /// <param name="grid">The grid.</param>
    /// <param name="heightsMm">The cell heights (<see cref="CellHeightsMm"/>).</param>
    /// <param name="maxSlopeDeg">The steepest walkable slope, 0..60 degrees.</param>
    public static void ApplySlope(WalkableGrid grid, int[] heightsMm, int maxSlopeDeg)
    {
        var limit = grid.CellMm * TangentMicros[maxSlopeDeg];
        for (var row = 0; row < grid.Side; row++)
        {
            for (var column = 0; column < grid.Side; column++)
            {
                var index = (row * grid.Side) + column;
                if (column + 1 < grid.Side)
                {
                    BlockIfSteep(grid, heightsMm, index, index + 1, limit);
                }

                if (row + 1 < grid.Side)
                {
                    BlockIfSteep(grid, heightsMm, index, index + grid.Side, limit);
                }
            }
        }
    }

    /// <summary>
    /// Blocks every cell whose centre is strictly inside the footprint of a blocking proxy grown by
    /// <paramref name="agentRadiusMm"/>. A proxy blocks when it reaches into the band from the
    /// ground to <paramref name="clearanceMm"/> above it; the ground is the first terrain's cell
    /// height, or 0 without terrain. Footprints are circles: sphere and capsule radius, half a
    /// box's diagonal (<see cref="PlacementKind.Footprint"/>).
    /// </summary>
    /// <param name="grid">The grid.</param>
    /// <param name="placements">A placements output (Chunk-local positions).</param>
    /// <param name="groundMm">The ground height per cell, or null for 0 everywhere.</param>
    /// <param name="agentRadiusMm">The agent radius in millimetres.</param>
    /// <param name="clearanceMm">The free height above the ground in millimetres.</param>
    public static void ApplyProxies(WalkableGrid grid, PlacementData placements, int[]? groundMm, int agentRadiusMm, int clearanceMm)
    {
        foreach (var item in placements.Objects)
        {
            if (item.Proxy is not { Kind: not ProxyKind.None } proxy)
            {
                continue;
            }

            var radius = PlacementKind.Footprint(proxy) + agentRadiusMm;
            if (radius <= 0)
            {
                continue;
            }

            var bottom = (long)item.YMm;
            var top = bottom + ProxyHeightMm(proxy);
            var first = Range(item.XMm - radius, grid);
            var last = Range(item.XMm + radius, grid);
            var firstRow = Range(item.ZMm - radius, grid);
            var lastRow = Range(item.ZMm + radius, grid);
            for (var row = firstRow; row <= lastRow; row++)
            {
                var zMm = WalkableGenerator.CellCentreMm(row, grid.CellMm);
                for (var column = first; column <= last; column++)
                {
                    var index = (row * grid.Side) + column;
                    var xMm = WalkableGenerator.CellCentreMm(column, grid.CellMm);
                    long ground = groundMm is null ? 0 : groundMm[index];
                    if (IntGeometry.DistanceSquared(xMm, zMm, item.XMm, item.ZMm) < radius * radius
                        && bottom < ground + clearanceMm && top > ground)
                    {
                        grid.Cells[index] = WalkableGenerator.Blocked;
                    }
                }
            }
        }
    }

    /// <summary>A proxy's full height: box y size, sphere diameter, capsule height.</summary>
    /// <param name="proxy">The proxy.</param>
    /// <returns>The height in millimetres.</returns>
    public static long ProxyHeightMm(ProxyShape proxy) => proxy.Kind switch
    {
        ProxyKind.Box or ProxyKind.Capsule => proxy.YMm,
        ProxyKind.Sphere => 2L * proxy.XMm,
        _ => 0,
    };

    private static void BlockIfSteep(WalkableGrid grid, int[] heightsMm, int a, int b, long limit)
    {
        if (Math.Abs((long)heightsMm[a] - heightsMm[b]) * TangentScale > limit)
        {
            grid.Cells[a] = WalkableGenerator.Blocked;
            grid.Cells[b] = WalkableGenerator.Blocked;
        }
    }

    /// <summary>The column (or row) of a Chunk-local coordinate, clamped to the grid.</summary>
    private static int Range(long mm, WalkableGrid grid) =>
        (int)Math.Clamp(BuiltInMath.FloorDiv(mm, grid.CellMm), 0, grid.Side - 1);
}
