namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Integer value noise on a world-space lattice (seamless across Chunks; M12 contract §4.5).</summary>
/// <remarks>
/// Every value is a function of the seed and World millimetres only, never of a Chunk, so two
/// neighbouring Chunks sample the same value on their shared edge. Integer arithmetic only (ADR 0082).
/// </remarks>
public static class IntNoise
{
    /// <summary>Added to the seed per octave so the octaves of <see cref="Fractal"/> are independent (the 32-bit golden ratio).</summary>
    private const uint OctaveSeedStep = 0x9E3779B9u;

    /// <summary>Lattice value in [0, 65536) from MurmurHash3 of (seed, x, z).</summary>
    /// <remarks>The hashed bytes are x then z as little-endian int64 (16 bytes), hashed with <paramref name="seed"/>; the value is the hash's top 16 bits.</remarks>
    /// <param name="seed">The noise seed.</param>
    /// <param name="x">Lattice column.</param>
    /// <param name="z">Lattice row.</param>
    /// <returns>The value.</returns>
    public static int Lattice(uint seed, long x, long z)
    {
        // MurmurHash3.Hash32 of the 16 little-endian bytes, unrolled into its four 4-byte blocks
        // (the noise's hot path; LatticeMatchesTheByteHash pins the equality).
        unchecked
        {
            var hash = MurmurHash3.MixBlock(seed, (uint)x);
            hash = MurmurHash3.MixBlock(hash, (uint)(x >> 32));
            hash = MurmurHash3.MixBlock(hash, (uint)z);
            hash = MurmurHash3.MixBlock(hash, (uint)(z >> 32));
            return (int)(MurmurHash3.Finish(hash, 16) >> 16);
        }
    }

    /// <summary>
    /// Smoothstep-interpolated value noise at world millimetres (xMm, zMm) with a cell size in mm;
    /// result Q16.16 in [0, 1).
    /// </summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Lattice cell size in millimetres (≥ 1).</param>
    /// <returns>The noise value; exactly the lattice value on a lattice point.</returns>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="cellMm"/> is below 1.</exception>
    public static Fixed16 Value(uint seed, long xMm, long zMm, int cellMm)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(cellMm, 1);
        var (cellX, restX) = FloorDivRem(xMm, cellMm);
        var (cellZ, restZ) = FloorDivRem(zMm, cellMm);
        var tx = Fixed16.SmoothStep(new Fixed16((int)((restX << 16) / cellMm)));
        var tz = Fixed16.SmoothStep(new Fixed16((int)((restZ << 16) / cellMm)));
        var v00 = new Fixed16(Lattice(seed, cellX, cellZ));
        var v10 = new Fixed16(Lattice(seed, cellX + 1, cellZ));
        var v01 = new Fixed16(Lattice(seed, cellX, cellZ + 1));
        var v11 = new Fixed16(Lattice(seed, cellX + 1, cellZ + 1));
        var near = Fixed16.Lerp(v00, v10, tx);
        var far = Fixed16.Lerp(v01, v11, tx);
        return Fixed16.Lerp(near, far, tz);
    }

    /// <summary>Sum of octaves (cell halves, amplitude × persistence permille), normalized to [0, 1).</summary>
    /// <remarks>
    /// Octave <c>o</c> samples <see cref="Value"/> with seed <c>seed + o · 0x9E3779B9</c> and cell
    /// <c>max(1, cellMm &gt;&gt; o)</c>; its amplitude is the previous one times
    /// <c>persistencePermille / 1000</c>, starting at 1. The weighted sum is divided by the sum of
    /// the amplitudes.
    /// </remarks>
    /// <param name="seed">The noise seed.</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Cell size of the first octave in millimetres (≥ 1).</param>
    /// <param name="octaves">Number of octaves (1..16).</param>
    /// <param name="persistencePermille">Amplitude factor per octave in permille (0..1000).</param>
    /// <returns>The noise value.</returns>
    /// <exception cref="ArgumentOutOfRangeException">An argument is outside its range.</exception>
    public static Fixed16 Fractal(uint seed, long xMm, long zMm, int cellMm, int octaves, int persistencePermille)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(cellMm, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(octaves, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(octaves, 16);
        ArgumentOutOfRangeException.ThrowIfLessThan(persistencePermille, 0);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(persistencePermille, 1000);
        var persistence = Fixed16.FromMilli(persistencePermille);
        var amplitude = Fixed16.One;
        long sum = 0;
        long total = 0;
        for (var octave = 0; octave < octaves; octave++)
        {
            var octaveSeed = unchecked(seed + ((uint)octave * OctaveSeedStep));
            var value = Value(octaveSeed, xMm, zMm, Math.Max(1, cellMm >> octave));
            sum += (value * amplitude).Raw;
            total += amplitude.Raw;
            amplitude *= persistence;
        }

        return new Fixed16((int)((sum << 16) / total));
    }

    /// <summary>Floor division: the cell index and the non-negative remainder in [0, divisor).</summary>
    private static (long Cell, long Offset) FloorDivRem(long value, int divisor)
    {
        var cell = value / divisor;
        var rest = value - (cell * divisor);
        if (rest < 0)
        {
            cell--;
            rest += divisor;
        }

        return (cell, rest);
    }
}
