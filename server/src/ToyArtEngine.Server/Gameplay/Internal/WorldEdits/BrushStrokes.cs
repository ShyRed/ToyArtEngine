using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>Converts the two brush forms (Rule Handlers' metres, the <c>EditTerrain</c> request's mm) into a <see cref="BrushStroke"/>.</summary>
internal static class BrushStrokes
{
    /// <summary>A <see cref="TerrainBrush"/> in metres: positions, radius and target to mm; strength × 1000 (mm or per mille).</summary>
    /// <param name="brush">The brush.</param>
    /// <returns>The stroke.</returns>
    public static BrushStroke FromMetres(TerrainBrush brush)
    {
        ArgumentNullException.ThrowIfNull(brush);
        return new BrushStroke(
            brush.Mode,
            (long)Math.Round(brush.Center.X * 1000, MidpointRounding.AwayFromZero),
            (long)Math.Round(brush.Center.Z * 1000, MidpointRounding.AwayFromZero),
            Clamp(brush.Radius * 1000),
            Clamp(brush.Strength * 1000),
            Clamp(brush.Target * 1000),
            brush.Material ?? "");
    }

    /// <summary>An <c>EditTerrain</c> request: the centre is a Chunk Key plus Chunk-local mm.</summary>
    /// <param name="request">The request.</param>
    /// <returns>The stroke.</returns>
    public static BrushStroke FromRequest(EditTerrainRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        const long chunkMm = ChunkKey.ChunkSizeM * 1000L;
        return new BrushStroke(
            request.Mode,
            (request.ChunkX * chunkMm) + request.XMm,
            (request.ChunkZ * chunkMm) + request.ZMm,
            request.RadiusMm,
            request.StrengthMm,
            request.TargetMm,
            request.Material ?? "");
    }

    /// <summary>A value in whole mm, saturated to int (NaN becomes -1, which validation refuses).</summary>
    private static int Clamp(double value) =>
        double.IsNaN(value) ? -1 : (int)Math.Clamp(Math.Round(value, MidpointRounding.AwayFromZero), int.MinValue, int.MaxValue);
}
