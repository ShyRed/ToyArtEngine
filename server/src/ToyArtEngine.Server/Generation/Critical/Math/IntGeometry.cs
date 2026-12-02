namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Integer geometry helpers for Critical Generators (M12 contract §4.5, ADR 0082).</summary>
public static class IntGeometry
{
    /// <summary>Millidegrees in a full turn.</summary>
    public const int FullTurnMilliDegrees = 360_000;

    /// <summary>Steps of <see cref="AtanTable"/> between ratio 0 and 1.</summary>
    private const int AtanSteps = 64;

    /// <summary><c>atan(i / 64)</c> in millidegrees for i = 0..64 (rounded to the nearest millidegree).</summary>
    private static ReadOnlySpan<int> AtanTable =>
    [
        0, 895, 1790, 2684, 3576, 4467, 5356, 6242, 7125, 8005, 8881, 9752, 10620, 11482, 12339, 13191,
        14036, 14876, 15709, 16535, 17354, 18166, 18970, 19767, 20556, 21337, 22109, 22874, 23629, 24376, 25115, 25844,
        26565, 27277, 27979, 28673, 29358, 30033, 30700, 31357, 32005, 32645, 33275, 33896, 34509, 35112, 35707, 36293,
        36870, 37439, 37999, 38550, 39094, 39629, 40156, 40675, 41186, 41689, 42184, 42672, 43152, 43625, 44091, 44549,
        45000,
    ];

    /// <summary><c>floor(sqrt(value))</c>, value ≥ 0.</summary>
    /// <param name="value">A non-negative value.</param>
    /// <returns>The integer square root.</returns>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="value"/> is negative.</exception>
    public static long Isqrt(long value)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(value);

        // Digit-by-digit (base 4) square root: exact, integer only.
        var remainder = (ulong)value;
        ulong root = 0;
        var bit = 1UL << 62;
        while (bit > remainder)
        {
            bit >>= 2;
        }

        while (bit != 0)
        {
            if (remainder >= root + bit)
            {
                remainder -= root + bit;
                root = (root >> 1) + bit;
            }
            else
            {
                root >>= 1;
            }

            bit >>= 2;
        }

        return (long)root;
    }

    /// <summary>Squared distance of two points.</summary>
    /// <param name="ax">First x.</param>
    /// <param name="az">First z.</param>
    /// <param name="bx">Second x.</param>
    /// <param name="bz">Second z.</param>
    /// <returns><c>(ax − bx)² + (az − bz)²</c>.</returns>
    public static long DistanceSquared(long ax, long az, long bx, long bz)
    {
        var dx = ax - bx;
        var dz = az - bz;
        return (dx * dx) + (dz * dz);
    }

    /// <summary>Bilinear sample of a heights grid (mm) at Chunk-local millimetres.</summary>
    /// <remarks>
    /// Sample (i, j) sits at Chunk-local <c>(i · chunkSizeMm / (samples − 1), j · chunkSizeMm / (samples − 1))</c>.
    /// Positions outside <c>[0, chunkSizeMm]</c> are clamped to the edge. The result is rounded half
    /// away from zero, so a position on a sample returns that sample exactly.
    /// </remarks>
    /// <param name="heightsMm">samples² heights, row-major (z rows, x columns).</param>
    /// <param name="samples">Samples per side (≥ 2).</param>
    /// <param name="chunkSizeMm">The Chunk edge in millimetres (≥ 1).</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <returns>The height in millimetres.</returns>
    /// <exception cref="ArgumentException">The grid size does not match <paramref name="samples"/>, or a size is out of range.</exception>
    public static int SampleHeightMm(ReadOnlySpan<int> heightsMm, int samples, int chunkSizeMm, long xMm, long zMm)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(samples, 2);
        ArgumentOutOfRangeException.ThrowIfLessThan(chunkSizeMm, 1);
        if (heightsMm.Length != samples * samples)
        {
            throw new ArgumentException("The heights grid must have samples² entries.", nameof(heightsMm));
        }

        var (column, restX) = Cell(xMm, samples, chunkSizeMm);
        var (row, restZ) = Cell(zMm, samples, chunkSizeMm);
        long size = chunkSizeMm;
        Int128 h00 = heightsMm[(row * samples) + column];
        Int128 h10 = heightsMm[(row * samples) + column + 1];
        Int128 h01 = heightsMm[((row + 1) * samples) + column];
        Int128 h11 = heightsMm[((row + 1) * samples) + column + 1];
        var near = (h00 * (size - restX)) + (h10 * restX);
        var far = (h01 * (size - restX)) + (h11 * restX);
        var weighted = (near * (size - restZ)) + (far * restZ);
        return (int)RoundDiv(weighted, (Int128)size * size);
    }

    /// <summary>Yaw in millidegrees of a direction, via an octant table (no atan).</summary>
    /// <remarks>
    /// Yaw 0 faces +Z and 90 000 faces +X (a rotation about +Y turns (0, 0, 1) into
    /// (sin yaw, 0, cos yaw)), the same convention as the client's quaternions. The zero vector
    /// gives 0. The table holds atan of 65 ratios; values between are interpolated linearly
    /// (error under 2 millidegrees).
    /// </remarks>
    /// <param name="dx">Direction x.</param>
    /// <param name="dz">Direction z.</param>
    /// <returns>Yaw in millidegrees, 0..359999.</returns>
    public static int YawFromDirection(long dx, long dz)
    {
        if (dx == 0 && dz == 0)
        {
            return 0;
        }

        var ax = dx < 0 ? -(Int128)dx : dx;
        var az = dz < 0 ? -(Int128)dz : dz;

        // The angle from +Z toward +X in the first quadrant, 0..90 000.
        var angle = ax <= az ? AtanOfRatio(ax, az) : 90_000 - AtanOfRatio(az, ax);
        var yaw = (dx >= 0, dz >= 0) switch
        {
            (true, true) => angle,
            (true, false) => 180_000 - angle,
            (false, false) => 180_000 + angle,
            (false, true) => FullTurnMilliDegrees - angle,
        };
        return yaw % FullTurnMilliDegrees;
    }

    /// <summary>atan(small / large) in millidegrees, 0 ≤ small ≤ large, large &gt; 0.</summary>
    private static int AtanOfRatio(Int128 small, Int128 large)
    {
        var position = (long)(small * (AtanSteps << 16) / large);
        var index = (int)(position >> 16);
        if (index >= AtanSteps)
        {
            return AtanTable[AtanSteps];
        }

        var fraction = position & 0xFFFF;
        var low = AtanTable[index];
        var high = AtanTable[index + 1];
        return low + (int)((((high - low) * fraction) + 32768) >> 16);
    }

    /// <summary>The cell (lower sample index) and the offset in it, scaled to chunkSize per cell.</summary>
    private static (int Index, long Offset) Cell(long positionMm, int samples, int chunkSizeMm)
    {
        var clamped = Math.Clamp(positionMm, 0, chunkSizeMm);
        var scaled = clamped * (samples - 1);
        var index = (int)(scaled / chunkSizeMm);
        var rest = scaled - ((long)index * chunkSizeMm);
        if (index >= samples - 1)
        {
            return (samples - 2, chunkSizeMm);
        }

        return (index, rest);
    }

    /// <summary><c>numerator / denominator</c> rounded half away from zero (denominator &gt; 0).</summary>
    private static Int128 RoundDiv(Int128 numerator, Int128 denominator)
    {
        var half = denominator / 2;
        return numerator >= 0 ? (numerator + half) / denominator : -((-numerator + half) / denominator);
    }
}
