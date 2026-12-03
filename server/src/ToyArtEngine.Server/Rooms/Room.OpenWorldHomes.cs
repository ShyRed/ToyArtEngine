using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Home Chunks of an Open World Room's Entities (M13 contract §11.2, §11.5): a Level networked Entity
/// lives in the Chunk of its Level document position, a placed Entity in the Chunk of its first op.
/// Every Edit Layer op of an Entity is filed under its home Chunk, and that Chunk must be loaded
/// before a Rule Handler's <c>place</c>, <c>remove</c> or <c>modify</c> appends to it: an unloaded
/// Chunk's ops are not in memory, so a new op could not be ordered after them. Room thread only.
/// </summary>
internal sealed partial class Room
{
    private LevelInfo? _levelHomesOf;
    private Dictionary<string, NetworkedEntityInfo> _levelEntities = new(StringComparer.Ordinal);
    private Dictionary<ChunkKey, List<NetworkedEntityInfo>> _levelEntitiesByChunk = [];

    /// <summary>The Chunk of a Level networked Entity's document position; false for other Stable IDs.</summary>
    private bool TryGetLevelHome(string stableId, out ChunkKey chunk)
    {
        IndexLevelEntities();
        var found = _levelEntities.TryGetValue(stableId, out var entry);
        chunk = found ? ChunkKey.FromPosition(entry!.Position.X, entry.Position.Z) : default;
        return found;
    }

    /// <summary>The Level document entry of a networked Entity; null for other Stable IDs.</summary>
    private NetworkedEntityInfo? LevelEntity(string stableId)
    {
        IndexLevelEntities();
        return _levelEntities.GetValueOrDefault(stableId);
    }

    /// <summary>The Level networked Entities whose document position lies in <paramref name="chunk"/>.</summary>
    private List<NetworkedEntityInfo> LevelEntitiesIn(ChunkKey chunk)
    {
        IndexLevelEntities();
        return _levelEntitiesByChunk.TryGetValue(chunk, out var entries) ? entries : [];
    }

    private void IndexLevelEntities()
    {
        if (ReferenceEquals(_levelHomesOf, LevelInfo))
        {
            return;
        }

        _levelHomesOf = LevelInfo;
        _levelEntities = new Dictionary<string, NetworkedEntityInfo>(StringComparer.Ordinal);
        _levelEntitiesByChunk = [];
        foreach (var entry in LevelInfo.NetworkedEntities)
        {
            var chunk = ChunkKey.FromPosition(entry.Position.X, entry.Position.Z);
            _levelEntities[entry.StableId] = entry;
            if (!_levelEntitiesByChunk.TryGetValue(chunk, out var entries))
            {
                entries = [];
                _levelEntitiesByChunk[chunk] = entries;
            }

            entries.Add(entry);
        }
    }

    /// <summary>
    /// Placed Entities spawned from a stored state of another Chunk before their home Chunk loaded in
    /// this Room: their home is unknown until it loads, so ops naming them are refused (TAE8953).
    /// </summary>
    private readonly HashSet<string> _homeNotLoaded = new(StringComparer.Ordinal);

    /// <summary>Notes an Entity spawned from a stored state: unless it is a Level Entity or its home Chunk is known, its home Chunk is not loaded.</summary>
    private void NoteSpawnedFromState(string stableId)
    {
        if (HostsOpenWorld && LevelEntity(stableId) is null && !EditLayerData.TryGetHomeChunk(stableId, out _))
        {
            _homeNotLoaded.Add(stableId);
        }
    }

    /// <summary>Throws TAE8953 for a placed Entity whose home Chunk (where its ops are filed) never loaded in this Room.</summary>
    private void RequireKnownHome(string stableId, ChunkKey standing)
    {
        if (_homeNotLoaded.Contains(stableId) && !EditLayerData.TryGetHomeChunk(stableId, out _))
        {
            throw ServerErrors.ChunkNotLoaded($"(the home Chunk of \"{stableId}\", which stands in {standing})");
        }
    }

    /// <summary>True for a Chunk of the Open World: inside the Chunk Key range and the Level's bounds (unbounded: every Chunk).</summary>
    private bool IsInOpenWorld(ChunkKey chunk) =>
        ChunkIndex.IdOf(chunk.X, chunk.Z) != ChunkIndex.None && OpenWorldSetting?.Bounds?.Contains(chunk) != false;

    /// <summary>
    /// In an Open World Room, throws TAE8953 unless <paramref name="chunk"/>'s slot loaded its Edit
    /// Layer (M13 §11.5); other Rooms hold their whole Game World and accept every Chunk.
    /// </summary>
    private void RequireLoadedEditChunk(ChunkKey chunk)
    {
        if (HostsOpenWorld && (!_slots.TryGetValue(chunk, out var slot) || !slot.StoreLoaded || slot.StoreFailed))
        {
            throw ServerErrors.ChunkNotLoaded(chunk.ToString());
        }
    }
}
