using System.Buffers.Binary;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Integer math of the built-in Critical Generators (M12 contract §4.4, §4.5): value noise on a
/// world-space lattice, Q16.16 smoothstep, integer square root and bilinear height sampling. Only
/// integer arithmetic, so the output is bit-identical on every platform.
/// </summary>
/// <remarks>
/// Written for stream B while the public <see cref="IntNoise"/> and <see cref="IntGeometry"/> were
/// stubs; the integrator may route these through them (which changes golden hashes only if the
/// formulas differ).
/// </remarks>
internal static class BuiltInMath
{
    /// <summary>1.0 in Q16.16.</summary>
    public const int One = Fixed16.OneRaw;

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

    /// <summary><c>floor(sqrt(value))</c> by the digit-by-digit method, value ≥ 0.</summary>
    /// <param name="value">A non-negative value.</param>
    /// <returns>The integer square root.</returns>
    public static long Isqrt(long value)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(value);
        long result = 0;
        long bit = 1L << 62;
        while (bit > value)
        {
            bit >>= 2;
        }

        while (bit != 0)
        {
            if (value >= result + bit)
            {
                value -= result + bit;
                result = (result >> 1) + bit;
            }
            else
            {
                result >>= 1;
            }

            bit >>= 2;
        }

        return result;
    }

    /// <summary>Lattice value in [0, 65536) from MurmurHash3 of (x, z) as little-endian int64s.</summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="x">Lattice column.</param>
    /// <param name="z">Lattice row.</param>
    /// <returns>The value.</returns>
    public static int Lattice(uint seed, long x, long z)
    {
        Span<byte> bytes = stackalloc byte[16];
        BinaryPrimitives.WriteInt64LittleEndian(bytes, x);
        BinaryPrimitives.WriteInt64LittleEndian(bytes[8..], z);
        return (int)(MurmurHash3.Hash32(bytes, seed) >> 16);
    }

    /// <summary><c>t·t·(3 − 2t)</c> in Q16.16, t in [0, 1].</summary>
    /// <param name="t">The parameter, raw Q16.16.</param>
    /// <returns>The smoothed value, raw Q16.16.</returns>
    public static int SmoothStep(int t)
    {
        var squared = ((long)t * t) >> 16;
        return (int)((squared * ((3L * One) - (2L * t))) >> 16);
    }

    /// <summary>Linear interpolation of raw values: <c>a + (b − a) · t</c>, t raw Q16.16.</summary>
    /// <param name="a">At t = 0.</param>
    /// <param name="b">At t = 1.</param>
    /// <param name="t">The parameter, raw Q16.16 in [0, 1].</param>
    /// <returns>The interpolated value.</returns>
    public static int Lerp(int a, int b, int t) => a + (int)(((long)(b - a) * t) >> 16);

    /// <summary>
    /// Smoothstep-interpolated value noise at world millimetres with a lattice cell size in mm;
    /// raw Q16.16 in [0, 1). Seamless across Chunks because it depends on world positions only.
    /// </summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Lattice cell size in millimetres (≥ 1).</param>
    /// <returns>The noise value, raw Q16.16.</returns>
    public static int ValueNoise(uint seed, long xMm, long zMm, int cellMm)
    {
        var cellX = FloorDiv(xMm, cellMm);
        var cellZ = FloorDiv(zMm, cellMm);
        var tx = SmoothStep((int)(((xMm - (cellX * cellMm)) << 16) / cellMm));
        var tz = SmoothStep((int)(((zMm - (cellZ * cellMm)) << 16) / cellMm));
        var top = Lerp(Lattice(seed, cellX, cellZ), Lattice(seed, cellX + 1, cellZ), tx);
        var bottom = Lerp(Lattice(seed, cellX, cellZ + 1), Lattice(seed, cellX + 1, cellZ + 1), tx);
        return Lerp(top, bottom, tz);
    }

    /// <summary>
    /// Sum of octaves (each with half the cell size and the amplitude times
    /// <paramref name="persistencePermille"/>/1000), normalized to raw Q16.16 in [0, 1).
    /// </summary>
    /// <param name="seed">The noise seed (octave i uses <c>seed + i · 0x9E3779B9</c>).</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Cell size of the first octave in millimetres.</param>
    /// <param name="octaves">Number of octaves (≥ 1).</param>
    /// <param name="persistencePermille">Amplitude factor per octave in permille.</param>
    /// <returns>The noise value, raw Q16.16.</returns>
    public static int Fractal(uint seed, long xMm, long zMm, int cellMm, int octaves, int persistencePermille)
    {
        long sum = 0;
        long total = 0;
        long amplitude = One;
        var cell = cellMm;
        for (var octave = 0; octave < octaves; octave++)
        {
            var octaveSeed = unchecked(seed + ((uint)octave * 0x9E3779B9u));
            sum += (ValueNoise(octaveSeed, xMm, zMm, cell) * amplitude) >> 16;
            total += amplitude;
            amplitude = Math.Max(1, amplitude * persistencePermille / 1000);
            cell = Math.Max(1, cell / 2);
        }

        return (int)Math.Min(One - 1, (sum << 16) / total);
    }

    /// <summary>Bilinear sample of a heights grid (mm) at Chunk-local millimetres, clamped to the grid.</summary>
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
