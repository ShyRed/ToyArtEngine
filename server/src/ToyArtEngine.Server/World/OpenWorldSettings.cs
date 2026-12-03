namespace ToyArtEngine.Server.World;

/// <summary>
/// A Level's <c>settings.openWorld</c> (Level format v5, M13 contract §4, ADR 0086): the Level is an
/// Open World hosted as one shared Open World Room.
/// </summary>
/// <param name="Rings">The Streaming Ring radii in Chunks.</param>
/// <param name="Bounds">The inclusive Chunk bounds, or null when unbounded.</param>
/// <param name="SeaLevel">The height of the camera-following sea in metres, or null for none.</param>
internal sealed record OpenWorldSettings(StreamingRings Rings, ChunkBounds? Bounds, double? SeaLevel);

/// <summary>Streaming Ring radii in Chunks (Chebyshev), 0 ≤ simulate ≤ render ≤ lowDetail ≤ 16.</summary>
/// <param name="Simulate">Chunks with colliders around a Player.</param>
/// <param name="Render">Chunks with full content around a Player.</param>
/// <param name="LowDetail">Chunks drawn from a Chunk Summary around a Player.</param>
internal sealed record StreamingRings(int Simulate, int Render, int LowDetail)
{
    /// <summary>The largest radius.</summary>
    public const int MaxRadius = 16;

    /// <summary>The default radii: simulate 1, render 3, low-detail 6.</summary>
    public static StreamingRings Default { get; } = new(1, 3, 6);
}

/// <summary>An inclusive Chunk Key range; min ≤ max per axis.</summary>
/// <param name="MinX">The smallest Chunk x.</param>
/// <param name="MinZ">The smallest Chunk z.</param>
/// <param name="MaxX">The largest Chunk x.</param>
/// <param name="MaxZ">The largest Chunk z.</param>
internal sealed record ChunkBounds(int MinX, int MinZ, int MaxX, int MaxZ)
{
    /// <summary>True when <paramref name="chunk"/> lies inside the bounds.</summary>
    /// <param name="chunk">The Chunk Key.</param>
    /// <returns>Whether the Chunk is inside.</returns>
    public bool Contains(ChunkKey chunk) => chunk.X >= MinX && chunk.X <= MaxX && chunk.Z >= MinZ && chunk.Z <= MaxZ;
}
