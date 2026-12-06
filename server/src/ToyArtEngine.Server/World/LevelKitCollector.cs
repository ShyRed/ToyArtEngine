using System.Text.Json;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.World;

/// <summary>
/// Collects the Gameplay Kit content of one Level while <see cref="LevelDocumentParser"/> reads it
/// (M16 contract §18.4): its Spawners (unreadable ones become TAE8977 problems), the collectible of
/// every entry (merged over its Prefab root) and of every Prefab root read with it.
/// </summary>
/// <param name="level">The Level's Asset ID.</param>
internal sealed class LevelKitCollector(string level)
{
    private readonly List<SpawnerInfo> _spawners = [];
    private readonly List<string> _spawnerProblems = [];
    private readonly Dictionary<string, CollectibleInfo> _collectibles = new(StringComparer.Ordinal);
    private readonly Dictionary<string, CollectibleInfo?> _prefabCollectibles = new(StringComparer.Ordinal);

    /// <summary>The readable Spawners in document order.</summary>
    public IReadOnlyList<SpawnerInfo> Spawners => _spawners;

    /// <summary>The TAE8977 messages of the Spawners that were skipped.</summary>
    public IReadOnlyList<string> SpawnerProblems => _spawnerProblems;

    /// <summary>The collectible of each Level entry that has one, by Stable ID.</summary>
    public IReadOnlyDictionary<string, CollectibleInfo> Collectibles => _collectibles;

    /// <summary>The collectible of each Prefab root read with the Level (null: none), by Prefab.</summary>
    public IReadOnlyDictionary<string, CollectibleInfo?> PrefabCollectibles => _prefabCollectibles;

    /// <summary>Adds the Spawner of a Level entry, if it has one.</summary>
    /// <param name="entry">The entry.</param>
    /// <param name="stableId">Its Stable ID.</param>
    /// <param name="position">Its position.</param>
    /// <param name="rotation">Its rotation.</param>
    public void AddSpawner(JsonElement entry, string stableId, Vector3d position, QuaternionD rotation)
    {
        if (LevelKitContent.ReadSpawner(entry, stableId, position, rotation, out var problem) is { } spawner)
        {
            _spawners.Add(spawner);
        }
        else if (problem is not null)
        {
            _spawnerProblems.Add(ServerErrors.InvalidSpawner(level, stableId, problem).What);
        }
    }

    /// <summary>Adds the merged collectible of a Level entry.</summary>
    /// <param name="stableId">Its Stable ID.</param>
    /// <param name="fields">Its fields over its Prefab root's.</param>
    public void AddCollectible(string stableId, CollectibleFields fields)
    {
        if (fields.ToInfo() is { } info)
        {
            _collectibles[stableId] = info;
        }
    }

    /// <summary>Adds the collectible of a Prefab root.</summary>
    /// <param name="prefab">The Prefab.</param>
    /// <param name="fields">Its root's fields.</param>
    public void AddPrefab(string prefab, CollectibleFields fields) => _prefabCollectibles[prefab] = fields.ToInfo();
}
