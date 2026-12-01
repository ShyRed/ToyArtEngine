using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Room's spatial index (M10 contract §7.1): packed Chunk Key (<see cref="ChunkKey.Id"/>) to the Net
/// Ids of the Entities stored in that Chunk. Owned by the Room's tick loop, which calls
/// <see cref="Sync"/> once per Tick before Snapshots: Entities whose stored transform changed Chunk
/// move, new ones are added and ones gone from the store are removed, so every path that changes the
/// store (owned updates, spawns, despawns, Edit ops) keeps the index right without calling it.
/// </summary>
internal sealed class ChunkIndex
{
    /// <summary>The id of "no Chunk": unplaced Entities and Chunks outside the Chunk Key range.</summary>
    public const long None = 0;

    private readonly Dictionary<long, HashSet<uint>> _cells = [];
    private readonly Dictionary<uint, long> _chunkOf = [];
    private readonly List<uint> _gone = [];

    /// <summary>The number of non-empty Chunks.</summary>
    public int ChunkCount => _cells.Count;

    /// <summary>The packed id of Chunk (<paramref name="x"/>, <paramref name="z"/>), or <see cref="None"/> outside the Chunk Key range.</summary>
    /// <param name="x">Chunk x.</param>
    /// <param name="z">Chunk z.</param>
    /// <returns>The id.</returns>
    public static long IdOf(int x, int z) =>
        x > -ChunkKey.Limit && x < ChunkKey.Limit && z > -ChunkKey.Limit && z < ChunkKey.Limit ? new ChunkKey(x, z).Id : None;

    /// <summary>The Chunk of a stored transform, or <see cref="None"/> while unplaced.</summary>
    /// <param name="transform">The transform.</param>
    /// <returns>The id.</returns>
    public static long IdOf(TransformState? transform) => transform is { } value ? IdOf(value.ChunkX, value.ChunkZ) : None;

    /// <summary>Brings the index in line with the store and sets every Entity's <see cref="ServerEntity.ChunkKeyId"/>.</summary>
    /// <param name="entities">The Room's Entity store.</param>
    public void Sync(IReadOnlyDictionary<uint, ServerEntity> entities)
    {
        ArgumentNullException.ThrowIfNull(entities);
        foreach (var entity in entities.Values)
        {
            var chunkId = IdOf(entity.Transform);
            entity.ChunkKeyId = chunkId;
            Move(entity.NetId, chunkId);
        }

        if (_chunkOf.Count == CountIndexed(entities))
        {
            return;
        }

        _gone.Clear();
        foreach (var netId in _chunkOf.Keys)
        {
            if (!entities.ContainsKey(netId))
            {
                _gone.Add(netId);
            }
        }

        foreach (var netId in _gone)
        {
            Move(netId, None);
        }
    }

    /// <summary>The Net Ids in Chunk <paramref name="chunkId"/> (empty when none); valid until the next <see cref="Sync"/>.</summary>
    /// <param name="chunkId">The Chunk id.</param>
    /// <returns>The Net Ids.</returns>
    public IReadOnlyCollection<uint> In(long chunkId) => _cells.TryGetValue(chunkId, out var cell) ? cell : [];

    private void Move(uint netId, long to)
    {
        var from = _chunkOf.GetValueOrDefault(netId, None);
        if (from == to)
        {
            return;
        }

        if (from != None && _cells.TryGetValue(from, out var old) && old.Remove(netId) && old.Count == 0)
        {
            _cells.Remove(from);
        }

        if (to == None)
        {
            _chunkOf.Remove(netId);
            return;
        }

        if (!_cells.TryGetValue(to, out var cell))
        {
            cell = [];
            _cells[to] = cell;
        }

        cell.Add(netId);
        _chunkOf[netId] = to;
    }

    private static int CountIndexed(IReadOnlyDictionary<uint, ServerEntity> entities)
    {
        var count = 0;
        foreach (var entity in entities.Values)
        {
            if (entity.ChunkKeyId != None)
            {
                count++;
            }
        }

        return count;
    }
}
