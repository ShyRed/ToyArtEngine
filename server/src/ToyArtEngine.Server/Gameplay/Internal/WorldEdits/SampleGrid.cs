using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>Orders Chunk Keys by x, then z.</summary>
internal sealed class ChunkOrder : IComparer<ChunkKey>
{
    /// <summary>The comparer.</summary>
    public static ChunkOrder Instance { get; } = new();

    /// <inheritdoc/>
    public int Compare(ChunkKey x, ChunkKey y) => x.X != y.X ? x.X.CompareTo(y.X) : x.Z.CompareTo(y.Z);
}

/// <summary>
/// The terrain samples of every Chunk as one World grid (M13 §13.3): global sample (gx, gz) lies at
/// World (gx · spacing, gz · spacing). A sample on a Chunk border belongs to two Chunks (four at a
/// corner), as index 0 of one and index <c>samples − 1</c> of the other. Loaded Chunks are looked up
/// once each and kept for the brush.
/// </summary>
internal sealed class SampleGrid
{
    private readonly Func<ChunkKey, BrushChunk?> _lookup;
    private readonly Dictionary<ChunkKey, BrushChunk?> _chunks = [];
    private readonly int _cells;

    /// <summary>Creates the grid for Chunks of <paramref name="samples"/> samples per side.</summary>
    /// <param name="samples">Samples per side (at least 2).</param>
    /// <param name="lookup">Looks up a loaded Chunk; null when it is not loaded.</param>
    public SampleGrid(int samples, Func<ChunkKey, BrushChunk?> lookup)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(samples, 2);
        Samples = samples;
        _cells = samples - 1;
        _lookup = lookup;
        SpacingMm = ChunkKey.ChunkSizeM * 1000.0 / _cells;
    }

    /// <summary>Samples per side of every Chunk.</summary>
    public int Samples { get; }

    /// <summary>The distance between two samples in mm.</summary>
    public double SpacingMm { get; }

    /// <summary>A loaded Chunk with this grid's sample count, or null.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>Its terrain, or null when not loaded (or with another sample count).</returns>
    public BrushChunk? Chunk(ChunkKey chunk)
    {
        if (!_chunks.TryGetValue(chunk, out var terrain))
        {
            terrain = _lookup(chunk) is { } found && found.Samples == Samples && found.GeneratedMm.Length >= Samples * Samples ? found : null;
            _chunks[chunk] = terrain;
        }

        return terrain;
    }

    /// <summary>Every (Chunk, sample index) that holds global sample (gx, gz): one inside a Chunk, two on an edge, four at a corner.</summary>
    /// <param name="gx">The global sample column.</param>
    /// <param name="gz">The global sample row.</param>
    /// <returns>The owners; the Chunk whose interior holds the sample first.</returns>
    public IReadOnlyList<(ChunkKey Chunk, int Index)> Owners(long gx, long gz)
    {
        var (chunkX, localX) = Split(gx);
        var (chunkZ, localZ) = Split(gz);
        var owners = new List<(ChunkKey Chunk, int Index)>(4) { (new ChunkKey(chunkX, chunkZ), Index(localX, localZ)) };
        if (localX == 0)
        {
            owners.Add((new ChunkKey(chunkX - 1, chunkZ), Index(_cells, localZ)));
        }

        if (localZ == 0)
        {
            owners.Add((new ChunkKey(chunkX, chunkZ - 1), Index(localX, _cells)));
        }

        if (localX == 0 && localZ == 0)
        {
            owners.Add((new ChunkKey(chunkX - 1, chunkZ - 1), Index(_cells, _cells)));
        }

        return owners;
    }

    /// <summary>The current height of global sample (gx, gz) in mm from the first loaded owner, or null when none is loaded.</summary>
    /// <param name="gx">The global sample column.</param>
    /// <param name="gz">The global sample row.</param>
    /// <returns>The height, or null.</returns>
    public long? HeightMm(long gx, long gz)
    {
        foreach (var (chunk, index) in Owners(gx, gz))
        {
            if (Chunk(chunk) is { } terrain)
            {
                return terrain.HeightMm(index);
            }
        }

        return null;
    }

    /// <summary>The mean current height of the 3 × 3 samples around (gx, gz), across Chunks; samples of Chunks that are not loaded are left out.</summary>
    /// <param name="gx">The global sample column.</param>
    /// <param name="gz">The global sample row.</param>
    /// <param name="centerMm">The centre sample's height (always counted).</param>
    /// <returns>The mean in mm.</returns>
    public double NeighbourMeanMm(long gx, long gz, long centerMm)
    {
        long sum = centerMm;
        var count = 1;
        for (var dz = -1; dz <= 1; dz++)
        {
            for (var dx = -1; dx <= 1; dx++)
            {
                if ((dx != 0 || dz != 0) && HeightMm(gx + dx, gz + dz) is { } height)
                {
                    sum += height;
                    count++;
                }
            }
        }

        return sum / (double)count;
    }

    private (int Chunk, int Local) Split(long global)
    {
        var chunk = (long)Math.Floor(global / (double)_cells);
        return ((int)chunk, (int)(global - (chunk * _cells)));
    }

    private int Index(int localX, int localZ) => (localZ * Samples) + localX;
}
