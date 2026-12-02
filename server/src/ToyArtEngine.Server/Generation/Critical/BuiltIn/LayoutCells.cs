using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Layout cell values (M12 contract §3.1, <c>LayoutCell</c>) and queries on a <see cref="LayoutData"/>
/// in Chunk-local millimetres. Walls and empty cells block; floor, corridor and door are walkable.
/// </summary>
internal static class LayoutCells
{
    /// <summary>Outside the layout.</summary>
    public const byte Empty = 0;

    /// <summary>Room floor.</summary>
    public const byte Floor = 1;

    /// <summary>Corridor.</summary>
    public const byte Corridor = 2;

    /// <summary>Wall.</summary>
    public const byte Wall = 3;

    /// <summary>Door: a corridor cell where a corridor enters a room.</summary>
    public const byte Door = 4;

    /// <summary>True for floor, corridor and door cells.</summary>
    /// <param name="cell">A cell value.</param>
    /// <returns>Whether a character can walk on it.</returns>
    public static bool IsWalkable(byte cell) => cell is Floor or Corridor or Door;

    /// <summary>The cell under a Chunk-local point; <see cref="Empty"/> outside the grid.</summary>
    /// <param name="layout">The layout.</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <returns>The cell value.</returns>
    public static byte At(LayoutData layout, long xMm, long zMm)
    {
        var column = BuiltInMath.FloorDiv(xMm - layout.OriginXMm, layout.CellMm);
        var row = BuiltInMath.FloorDiv(zMm - layout.OriginZMm, layout.CellMm);
        if (column < 0 || row < 0 || column >= layout.Columns || row >= layout.Rows)
        {
            return Empty;
        }

        return layout.Cells[(row * layout.Columns) + column];
    }

    /// <summary>Squared distance from a Chunk-local point to the square of a cell (0 inside it).</summary>
    /// <param name="layout">The layout.</param>
    /// <param name="column">The cell column.</param>
    /// <param name="row">The cell row.</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <returns>The squared distance in mm².</returns>
    public static long DistanceSquaredToCell(LayoutData layout, int column, int row, long xMm, long zMm)
    {
        long minX = layout.OriginXMm + ((long)column * layout.CellMm);
        long minZ = layout.OriginZMm + ((long)row * layout.CellMm);
        var dx = Math.Max(0, Math.Max(minX - xMm, xMm - (minX + layout.CellMm)));
        var dz = Math.Max(0, Math.Max(minZ - zMm, zMm - (minZ + layout.CellMm)));
        return (dx * dx) + (dz * dz);
    }

    /// <summary>
    /// The squared distance from a point to the nearest cell with <paramref name="match"/> among the
    /// cells within <paramref name="radiusMm"/>, or <see cref="long.MaxValue"/> when none is that close.
    /// </summary>
    /// <param name="layout">The layout.</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <param name="radiusMm">The search radius in millimetres (≥ 0).</param>
    /// <param name="match">Which cell values count.</param>
    /// <returns>The squared distance in mm², or <see cref="long.MaxValue"/>.</returns>
    public static long NearestSquared(LayoutData layout, long xMm, long zMm, long radiusMm, Func<byte, bool> match)
    {
        var reach = BuiltInMath.CeilDiv(radiusMm, layout.CellMm) + 1;
        var centreColumn = BuiltInMath.FloorDiv(xMm - layout.OriginXMm, layout.CellMm);
        var centreRow = BuiltInMath.FloorDiv(zMm - layout.OriginZMm, layout.CellMm);
        var firstColumn = (int)Math.Max(0, centreColumn - reach);
        var lastColumn = (int)Math.Min(layout.Columns - 1, centreColumn + reach);
        var firstRow = (int)Math.Max(0, centreRow - reach);
        var lastRow = (int)Math.Min(layout.Rows - 1, centreRow + reach);
        var best = long.MaxValue;
        for (var row = firstRow; row <= lastRow; row++)
        {
            for (var column = firstColumn; column <= lastColumn; column++)
            {
                if (match(layout.Cells[(row * layout.Columns) + column]))
                {
                    best = Math.Min(best, DistanceSquaredToCell(layout, column, row, xMm, zMm));
                }
            }
        }

        return best <= radiusMm * radiusMm ? best : long.MaxValue;
    }
}
