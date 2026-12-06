using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>The Room's current Critical Data (Rule Handlers: <c>GameActionContext.Critical</c>; M12 contract §10.5).</summary>
public interface ICriticalWorld
{
    /// <summary>Revision of the applied Critical Data; 0 when none.</summary>
    uint Revision { get; }

    /// <summary>Gameplay objects of every placement step, in step then id order.</summary>
    IReadOnlyList<GameplayObject> Objects { get; }

    /// <summary>Terrain height in metres at a World x, z inside the Level's Chunk; false without terrain.</summary>
    /// <param name="x">World x in metres.</param>
    /// <param name="z">World z in metres.</param>
    /// <param name="y">The height in metres.</param>
    /// <returns>True when the Level has terrain at x, z.</returns>
    bool TryGetHeight(double x, double z, out double y);

    /// <summary>The layout cell at a World x, z; false without a layout or outside it.</summary>
    /// <param name="x">World x in metres.</param>
    /// <param name="z">World z in metres.</param>
    /// <param name="cell">The cell value (0 empty, 1 floor, 2 corridor, 3 wall, 4 door).</param>
    /// <returns>True when a layout covers x, z.</returns>
    bool TryGetLayoutCell(double x, double z, out byte cell);

    /// <summary>
    /// Whether the Walkable Data (<c>walkable@1</c>, M16 contract §10.1) marks the cell at a World x, z
    /// walkable; false without Walkable Data or outside its grid.
    /// </summary>
    /// <param name="x">World x in metres.</param>
    /// <param name="z">World z in metres.</param>
    /// <param name="walkable">True when the cell value is 1 or more.</param>
    /// <returns>True when Walkable Data covers x, z.</returns>
    bool TryGetWalkable(double x, double z, out bool walkable);
}

/// <summary>The <see cref="ICriticalWorld"/> of a Room without Critical Data: revision 0, nothing to query.</summary>
public sealed class EmptyCriticalWorld : ICriticalWorld
{
    private EmptyCriticalWorld()
    {
    }

    /// <summary>The one instance.</summary>
    public static EmptyCriticalWorld Instance { get; } = new();

    /// <inheritdoc/>
    public uint Revision => 0;

    /// <inheritdoc/>
    public IReadOnlyList<GameplayObject> Objects => [];

    /// <inheritdoc/>
    public bool TryGetHeight(double x, double z, out double y)
    {
        y = 0;
        return false;
    }

    /// <inheritdoc/>
    public bool TryGetLayoutCell(double x, double z, out byte cell)
    {
        cell = 0;
        return false;
    }

    /// <inheritdoc/>
    public bool TryGetWalkable(double x, double z, out bool walkable)
    {
        walkable = false;
        return false;
    }
}
