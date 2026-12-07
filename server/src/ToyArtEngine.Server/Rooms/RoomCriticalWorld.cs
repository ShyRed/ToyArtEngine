using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// One revision of a Room's Critical Data as Rule Handlers query it (<see cref="ICriticalWorld"/>,
/// M12 contract §10.5, M16 §10.1): the first terrain, layout and walkable outputs and the Gameplay Objects of every
/// placement step, in step then id order. Immutable; the Room builds a new one per revision and reads
/// it on its thread only. Heights and cells are sampled the way <c>terrainHeightAt</c> and
/// <c>layoutCellAt</c> of <c>@toyart/core</c> sample them.
/// </summary>
internal sealed class RoomCriticalWorld : ICriticalWorld
{
    /// <summary>The side of a Chunk Critical Data covers, in metres (<c>CRITICAL_CHUNK_SIZE_M</c>).</summary>
    public const int ChunkSizeMeters = 64;

    private readonly ChunkKey _chunk;
    private readonly TerrainData? _terrain;
    private readonly LayoutData? _layout;
    private readonly WalkableData? _walkable;

    /// <summary>Reads the outputs of <paramref name="result"/>.</summary>
    /// <param name="revision">The revision of these outputs.</param>
    /// <param name="chunk">The Level's Chunk.</param>
    /// <param name="result">The step outputs.</param>
    public RoomCriticalWorld(uint revision, ChunkKey chunk, CriticalChunkResult result)
    {
        ArgumentNullException.ThrowIfNull(result);
        Revision = revision;
        _chunk = chunk;
        var objects = new List<GameplayObject>();
        foreach (var step in result.Outputs)
        {
            switch (step.Payload.Data)
            {
                case TerrainData terrain when _terrain is null && IsComplete(terrain):
                    _terrain = terrain;
                    break;
                case LayoutData layout when _layout is null && layout.CellMm > 0 && layout.Cells.Length >= layout.Columns * layout.Rows:
                    _layout = layout;
                    break;
                case PlacementData placements:
                    objects.AddRange(placements.Objects.OrderBy(entry => entry.Id));
                    break;
                case WalkableData walkable when _walkable is null && walkable.CellSizeMm > 0 && walkable.Cells.Length >= walkable.Width * walkable.Depth:
                    _walkable = walkable;
                    break;
            }
        }

        Objects = objects;
    }

    /// <inheritdoc/>
    public uint Revision { get; }

    /// <inheritdoc/>
    public IReadOnlyList<GameplayObject> Objects { get; }

    /// <inheritdoc/>
    public bool TryGetHeight(double x, double z, out double y)
    {
        y = 0;
        var (localX, localZ) = Local(x, z);
        if (_terrain is not { } terrain || !Inside(localX, localZ))
        {
            return false;
        }

        var last = terrain.Samples - 1;
        var spacing = (double)ChunkSizeMeters / last;
        var gx = Math.Clamp(localX / spacing, 0, last);
        var gz = Math.Clamp(localZ / spacing, 0, last);
        var x0 = Math.Min((int)Math.Floor(gx), last - 1);
        var z0 = Math.Min((int)Math.Floor(gz), last - 1);
        var fx = gx - x0;
        var fz = gz - z0;
        var near = Height(terrain, x0, z0) + ((Height(terrain, x0 + 1, z0) - Height(terrain, x0, z0)) * fx);
        var far = Height(terrain, x0, z0 + 1) + ((Height(terrain, x0 + 1, z0 + 1) - Height(terrain, x0, z0 + 1)) * fx);
        y = near + ((far - near) * fz);
        return true;
    }

    /// <inheritdoc/>
    public bool TryGetLayoutCell(double x, double z, out byte cell)
    {
        cell = 0;
        if (_layout is not { } layout)
        {
            return false;
        }

        var (localX, localZ) = Local(x, z);
        var column = (long)Math.Floor(((localX * 1000) - layout.OriginXMm) / layout.CellMm);
        var row = (long)Math.Floor(((localZ * 1000) - layout.OriginZMm) / layout.CellMm);
        if (column < 0 || row < 0 || column >= layout.Columns || row >= layout.Rows)
        {
            return false;
        }

        cell = layout.Cells[(row * layout.Columns) + column];
        return true;
    }

    /// <inheritdoc/>
    public bool TryGetWalkable(double x, double z, out bool walkable)
    {
        walkable = false;
        if (_walkable is not { } grid || !double.IsFinite(x) || !double.IsFinite(z))
        {
            return false;
        }

        var (localX, localZ) = Local(x, z);
        var column = Math.Floor(localX * 1000 / grid.CellSizeMm);
        var row = Math.Floor(localZ * 1000 / grid.CellSizeMm);
        if (column < 0 || row < 0 || column >= grid.Width || row >= grid.Depth)
        {
            return false;
        }

        walkable = grid.Cells[((int)row * grid.Width) + (int)column] != 0;
        return true;
    }

    private (double X, double Z) Local(double x, double z) => (x - ((double)ChunkSizeMeters * _chunk.X), z - ((double)ChunkSizeMeters * _chunk.Z));

    private static bool Inside(double localX, double localZ) => localX is >= 0 and <= ChunkSizeMeters && localZ is >= 0 and <= ChunkSizeMeters;

    private static bool IsComplete(TerrainData terrain) =>
        terrain.Samples >= 2 && terrain.Heights.Length >= terrain.Samples * terrain.Samples * 2;

    /// <summary>Sample (x, z) in metres: <c>(baseMm + h · stepMm) / 1000</c>, h a little-endian uint16, rows along z.</summary>
    private static double Height(TerrainData terrain, int x, int z)
    {
        var index = ((z * terrain.Samples) + x) * 2;
        var steps = BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(index, 2));
        return (terrain.BaseMm + ((long)steps * terrain.StepMm)) / 1000.0;
    }
}
