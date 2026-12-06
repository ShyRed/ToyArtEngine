using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The <see cref="ICriticalWorld"/> of an Open World Room (M13 contract §11.5): height and layout
/// queries for any Active Chunk with Critical Data, terrain edits applied. A view over the Room's
/// Chunk slots, read on the Room thread only.
/// </summary>
/// <param name="room">The Open World Room.</param>
internal sealed class OpenWorldCriticalWorld(Room room) : ICriticalWorld
{
    /// <summary>The home Chunk's revision (0 while it has no Critical Data).</summary>
    public uint Revision =>
        room.ChunkSlots.TryGetValue(room.LevelInfo.Chunk, out var home) && home.Ready ? home.Revision : 0;

    /// <summary>The Gameplay Objects of every Active Chunk, in Chunk (x, then z), step, then id order; positions are Chunk-local.</summary>
    public IReadOnlyList<GameplayObject> Objects =>
        [.. room.ChunkSlots.Values
            .Where(IsQueryable)
            .OrderBy(slot => slot.Chunk.X)
            .ThenBy(slot => slot.Chunk.Z)
            .SelectMany(slot => slot.World!.Objects)];

    /// <summary>The Gameplay Objects of one Active Chunk with Critical Data (Chunk-local positions), empty otherwise.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>Its objects in step, then id order.</returns>
    public IReadOnlyList<GameplayObject> ObjectsOf(ChunkKey chunk) =>
        room.ChunkSlots.TryGetValue(chunk, out var slot) && IsQueryable(slot) ? slot.World!.Objects : [];

    /// <inheritdoc/>
    public bool TryGetHeight(double x, double z, out double y)
    {
        y = 0;
        if (Slot(x, z) is not { Terrain: { } terrain } slot || room.EditedHeights(slot) is not { } heights)
        {
            return false;
        }

        y = ChunkTerrain.HeightAt(heights, terrain.Terrain.Samples, x - ((double)ChunkKey.ChunkSizeM * slot.Chunk.X), z - ((double)ChunkKey.ChunkSizeM * slot.Chunk.Z));
        return true;
    }

    /// <inheritdoc/>
    public bool TryGetLayoutCell(double x, double z, out byte cell)
    {
        cell = 0;
        return Slot(x, z) is { World: { } world } && world.TryGetLayoutCell(x, z, out cell);
    }

    /// <inheritdoc/>
    /// <remarks>Reads the Walkable Data of the Active Chunk at x, z as generated; terrain edits do not change it.</remarks>
    public bool TryGetWalkable(double x, double z, out bool walkable)
    {
        walkable = false;
        return Slot(x, z) is { World: { } world } && world.TryGetWalkable(x, z, out walkable);
    }

    private ChunkSlot? Slot(double x, double z)
    {
        if (!double.IsFinite(x) || !double.IsFinite(z) || Math.Abs(x) >= (double)ChunkKey.Limit * ChunkKey.ChunkSizeM || Math.Abs(z) >= (double)ChunkKey.Limit * ChunkKey.ChunkSizeM)
        {
            return null;
        }

        return room.ChunkSlots.TryGetValue(ChunkKey.FromPosition(x, z), out var slot) && IsQueryable(slot) ? slot : null;
    }

    private static bool IsQueryable(ChunkSlot slot) => slot.State == OpenWorldChunkState.Active && slot.Ready && slot.World is not null;
}
