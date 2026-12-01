using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The stored form of a position in the persistence tables (M10 contract §10.2, ADR 0075): a Chunk
/// Key (64 m Chunks) plus Chunk-local x and z and an absolute y, in double metres.
/// </summary>
internal static class PersistedPosition
{
    /// <summary>The Chunk-local x and z of an absolute <paramref name="position"/> in <paramref name="chunk"/>.</summary>
    /// <param name="chunk">The Chunk the row belongs to.</param>
    /// <param name="position">The absolute position.</param>
    /// <returns>Chunk-local x, absolute y, Chunk-local z.</returns>
    public static (double X, double Y, double Z) ToLocal(ChunkKey chunk, Vector3d position) =>
        (position.X - ((double)chunk.X * ChunkKey.ChunkSizeM), position.Y, position.Z - ((double)chunk.Z * ChunkKey.ChunkSizeM));

    /// <summary>The absolute position of a stored Chunk-local one.</summary>
    /// <param name="chunk">The row's Chunk.</param>
    /// <param name="x">Chunk-local x.</param>
    /// <param name="y">Absolute y.</param>
    /// <param name="z">Chunk-local z.</param>
    /// <returns>The absolute position.</returns>
    public static Vector3d ToAbsolute(ChunkKey chunk, double x, double y, double z) =>
        new(x + ((double)chunk.X * ChunkKey.ChunkSizeM), y, z + ((double)chunk.Z * ChunkKey.ChunkSizeM));
}
