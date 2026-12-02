namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Integer geometry helpers for Critical Generators (M12 contract §4.5, ADR 0082).</summary>
public static class IntGeometry
{
    /// <summary><c>floor(sqrt(value))</c>, value ≥ 0.</summary>
    /// <param name="value">A non-negative value.</param>
    /// <returns>The integer square root.</returns>
    public static long Isqrt(long value) => throw new NotImplementedException("Stream A implements IntGeometry.Isqrt (M12 §4.5).");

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
    /// <param name="heightsMm">samples² heights, row-major (z rows, x columns).</param>
    /// <param name="samples">Samples per side.</param>
    /// <param name="chunkSizeMm">The Chunk edge in millimetres.</param>
    /// <param name="xMm">Chunk-local x in millimetres.</param>
    /// <param name="zMm">Chunk-local z in millimetres.</param>
    /// <returns>The height in millimetres.</returns>
    public static int SampleHeightMm(ReadOnlySpan<int> heightsMm, int samples, int chunkSizeMm, long xMm, long zMm) =>
        throw new NotImplementedException("Stream A implements IntGeometry.SampleHeightMm (M12 §4.5).");

    /// <summary>Yaw in millidegrees of a direction, via an octant table (no atan).</summary>
    /// <param name="dx">Direction x.</param>
    /// <param name="dz">Direction z.</param>
    /// <returns>Yaw in millidegrees, 0..359999.</returns>
    public static int YawFromDirection(long dx, long dz) => throw new NotImplementedException("Stream A implements IntGeometry.YawFromDirection (M12 §4.5).");
}
