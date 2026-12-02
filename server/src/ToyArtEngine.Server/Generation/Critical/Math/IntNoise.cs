namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Integer value noise on a world-space lattice (seamless across Chunks; M12 contract §4.5).</summary>
public static class IntNoise
{
    /// <summary>Lattice value in [0, 65536) from MurmurHash3 of (seed, x, z).</summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="x">Lattice column.</param>
    /// <param name="z">Lattice row.</param>
    /// <returns>The value.</returns>
    public static int Lattice(uint seed, long x, long z) => throw new NotImplementedException("Stream A implements IntNoise.Lattice (M12 §4.5).");

    /// <summary>
    /// Smoothstep-interpolated value noise at world millimetres (xMm, zMm) with a cell size in mm;
    /// result Q16.16 in [0, 1).
    /// </summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Lattice cell size in millimetres.</param>
    /// <returns>The noise value.</returns>
    public static Fixed16 Value(uint seed, long xMm, long zMm, int cellMm) => throw new NotImplementedException("Stream A implements IntNoise.Value (M12 §4.5).");

    /// <summary>Sum of octaves (cell halves, amplitude × persistence permille), normalized to [0, 1).</summary>
    /// <param name="seed">The noise seed.</param>
    /// <param name="xMm">World x in millimetres.</param>
    /// <param name="zMm">World z in millimetres.</param>
    /// <param name="cellMm">Cell size of the first octave in millimetres.</param>
    /// <param name="octaves">Number of octaves.</param>
    /// <param name="persistencePermille">Amplitude factor per octave in permille.</param>
    /// <returns>The noise value.</returns>
    public static Fixed16 Fractal(uint seed, long xMm, long zMm, int cellMm, int octaves, int persistencePermille) =>
        throw new NotImplementedException("Stream A implements IntNoise.Fractal (M12 §4.5).");
}
