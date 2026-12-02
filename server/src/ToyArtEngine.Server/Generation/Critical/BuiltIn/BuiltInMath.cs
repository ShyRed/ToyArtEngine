namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Integer helpers of the built-in Critical Generators (M12 contract §4.4) that
/// <see cref="IntNoise"/> and <see cref="IntGeometry"/> do not cover: floor and ceiling division,
/// and the height sampling <c>placements@1</c> shipped with.
/// </summary>
internal static class BuiltInMath
{
    /// <summary>Floor division (rounds towards negative infinity), <paramref name="divisor"/> &gt; 0.</summary>
    /// <param name="value">The dividend.</param>
    /// <param name="divisor">A positive divisor.</param>
    /// <returns><c>floor(value / divisor)</c>.</returns>
    public static long FloorDiv(long value, long divisor)
    {
        var quotient = value / divisor;
        return (value % divisor != 0 && value < 0) ? quotient - 1 : quotient;
    }

    /// <summary>Ceiling division of non-negative values.</summary>
    /// <param name="value">A non-negative dividend.</param>
    /// <param name="divisor">A positive divisor.</param>
    /// <returns><c>ceil(value / divisor)</c>.</returns>
    public static long CeilDiv(long value, long divisor) => (value + divisor - 1) / divisor;

    /// <summary>
    /// Bilinear sample of a heights grid (mm) at Chunk-local millimetres, clamped to the grid; each
    /// interpolation step rounds towards negative infinity. <c>placements@1</c> places objects with
    /// it, and its golden hashes depend on it: <see cref="IntGeometry.SampleHeightMm"/> rounds the
    /// whole sum half away from zero instead, which differs by up to 1 mm, so switching to it needs
    /// a new <c>placements</c> Generator Version.
    /// </summary>
    /// <param name="heightsMm">samples² heights, row-major (z rows, x columns).</param>
    /// <param name="samples">Samples per side (≥ 2).</param>
    /// <param name="chunkSizeMm">The Chunk edge in millimetres.</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <returns>The height in millimetres.</returns>
    public static int SampleHeightMm(ReadOnlySpan<int> heightsMm, int samples, int chunkSizeMm, long xMm, long zMm)
    {
        var (column, fx) = GridCoordinate(xMm, samples, chunkSizeMm);
        var (row, fz) = GridCoordinate(zMm, samples, chunkSizeMm);
        long h00 = heightsMm[(row * samples) + column];
        long h10 = heightsMm[(row * samples) + column + 1];
        long h01 = heightsMm[((row + 1) * samples) + column];
        long h11 = heightsMm[((row + 1) * samples) + column + 1];
        var top = h00 + FloorDiv((h10 - h00) * fx, chunkSizeMm);
        var bottom = h01 + FloorDiv((h11 - h01) * fx, chunkSizeMm);
        return (int)(top + FloorDiv((bottom - top) * fz, chunkSizeMm));
    }

    /// <summary>The cell index and the fraction (out of <paramref name="chunkSizeMm"/>) of a coordinate.</summary>
    private static (int Index, long Fraction) GridCoordinate(long mm, int samples, int chunkSizeMm)
    {
        var scaled = Math.Clamp(mm, 0, chunkSizeMm) * (samples - 1);
        var index = (int)(scaled / chunkSizeMm);
        var fraction = scaled - ((long)index * chunkSizeMm);
        if (index >= samples - 1)
        {
            return (samples - 2, chunkSizeMm);
        }

        return (index, fraction);
    }
}
