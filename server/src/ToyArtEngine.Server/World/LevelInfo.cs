using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.World;

/// <summary>
/// The Level as the server reads it (M10 contract §5.2): its spawn points and networked Entities.
/// A Level the server cannot read is a code Level (<see cref="Code"/>), which behaves as in M09.
/// </summary>
/// <param name="Key">The Level key.</param>
/// <param name="FromDocument">True when read from a Level document; false for a code Level.</param>
/// <param name="Chunk">The Level's Chunk.</param>
/// <param name="SpawnPointName">The spawn point name Players use (<c>settings.spawnPoint</c>, default "default").</param>
/// <param name="SpawnPoints">Every spawn point entry.</param>
/// <param name="NetworkedEntities">Every networked Entity.</param>
internal sealed record LevelInfo(
    string Key, bool FromDocument, ChunkKey Chunk, string SpawnPointName, IReadOnlyList<SpawnPointInfo> SpawnPoints, IReadOnlyList<NetworkedEntityInfo> NetworkedEntities)
{
    /// <summary>No Prefabs read.</summary>
    private static readonly IReadOnlyDictionary<string, NetworkedSettings?> NoPrefabs = new Dictionary<string, NetworkedSettings?>(StringComparer.Ordinal);

    /// <summary>
    /// The merged root <c>networked</c> settings (null: not networked or unreadable) of every Prefab
    /// read with the Level and its Game World, so an Edit Layer <c>place</c> on the Room thread needs
    /// no document read (invariant 5).
    /// </summary>
    public IReadOnlyDictionary<string, NetworkedSettings?> Prefabs { get; init; } = NoPrefabs;

    /// <summary>
    /// The Level Recipe (<c>settings.recipe</c>, M12 §5.2); null when the Level names none, which
    /// behaves exactly as in M11 (invariant 8).
    /// </summary>
    public LevelRecipe? Recipe { get; init; }

    /// <summary>
    /// The Open World setting (<c>settings.openWorld</c>, M13 §4); null for a plain Level, which
    /// behaves exactly as in M12 (M13 invariant 2), and for a malformed setting.
    /// </summary>
    public OpenWorldSettings? OpenWorld { get; init; }

    /// <summary>
    /// The problems of a malformed <c>settings.openWorld</c>, each starting with its field path
    /// (empty when the setting is valid or absent): the Level cannot be hosted as an Open World (TAE8944).
    /// </summary>
    public IReadOnlyList<string> OpenWorldProblems { get; init; } = [];

    /// <summary>
    /// The Level document's revision when it was read ("" for a code Level): a Room's live preview
    /// ends when the document's revision changes (M12 §10.4).
    /// </summary>
    public string DocumentRevision { get; init; } = "";

    /// <summary>The Level entries with a readable <c>spawner</c> (M16 §18.4), in document order.</summary>
    public IReadOnlyList<SpawnerInfo> Spawners { get; init; } = [];

    /// <summary>The TAE8977 messages of <c>spawner</c> entries the server could not read (each Spawner is skipped).</summary>
    public IReadOnlyList<string> SpawnerProblems { get; init; } = [];

    /// <summary>The <c>collectible</c> of each Level entry (merged over its Prefab root), by Stable ID (M16 §18.3).</summary>
    public IReadOnlyDictionary<string, CollectibleInfo> Collectibles { get; init; } = new Dictionary<string, CollectibleInfo>(StringComparer.Ordinal);

    /// <summary>The <c>collectible</c> of each Prefab root read with the Level (null: none), by Prefab (M16 §18.3).</summary>
    public IReadOnlyDictionary<string, CollectibleInfo?> PrefabCollectibles { get; init; } = new Dictionary<string, CollectibleInfo?>(StringComparer.Ordinal);

    /// <summary>The spawn point name when the Level names none.</summary>
    public const string DefaultSpawnPointName = "default";

    /// <summary>A code Level: no spawn points, no networked Entities (M09 behaviour).</summary>
    /// <param name="key">The Level key.</param>
    /// <returns>The empty info.</returns>
    public static LevelInfo Code(string key) => new(key, false, default, DefaultSpawnPointName, [], []);
}

/// <summary>One spawn point entry (<c>spawnPoint { name }</c>).</summary>
/// <param name="Name">The spawn point name.</param>
/// <param name="Position">The position in metres.</param>
/// <param name="Rotation">The rotation.</param>
internal sealed record SpawnPointInfo(string Name, Vector3d Position, QuaternionD Rotation);

/// <summary>One networked Level Entity (entry or Prefab root with <c>networked</c>).</summary>
/// <param name="StableId">The entry's Stable ID.</param>
/// <param name="Prefab">The entry's Prefab ("" when none).</param>
/// <param name="Position">The position in metres.</param>
/// <param name="Rotation">The rotation.</param>
/// <param name="Settings">The merged <c>networked</c> fields.</param>
internal sealed record NetworkedEntityInfo(string StableId, string Prefab, Vector3d Position, QuaternionD Rotation, NetworkedSettings Settings);

/// <summary>The <c>networked</c> Component's fields.</summary>
/// <param name="Delegated">True for <c>simulation: "delegated"</c>, false for <c>"server"</c>.</param>
/// <param name="Transferable">Players may request ownership.</param>
/// <param name="Persist">The state is saved with the Game World.</param>
internal sealed record NetworkedSettings(bool Delegated, bool Transferable, bool Persist);

/// <summary>Reads Levels for Rooms (M10 §5.2), cached per key and document revision.</summary>
internal interface ILevelCatalog
{
    /// <summary>The Level <paramref name="levelKey"/>, or <see cref="LevelInfo.Code"/> when it cannot be read.</summary>
    /// <param name="levelKey">The Level key.</param>
    /// <returns>The Level info.</returns>
    LevelInfo Get(string levelKey);

    /// <summary>
    /// The merged <c>networked</c> fields of a Prefab's root, or null when the root is not networked or
    /// the Prefab cannot be read: an Edit Layer <c>place</c> of such a Prefab creates a networked Entity (§10.4).
    /// </summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <returns>The settings, or null.</returns>
    NetworkedSettings? PrefabNetworking(string prefab) => null;

    /// <summary>
    /// The <c>collectible</c> of a Prefab's root, or null when it has none or cannot be read: a
    /// <c>PickUp</c> of an Entity that is not a Level entry reads it (M16 §18.3).
    /// </summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <returns>The collectible, or null.</returns>
    CollectibleInfo? PrefabCollectible(string prefab) => null;
}

/// <summary>The catalog until the Project content reader is wired: every Level is a code Level.</summary>
internal sealed class CodeLevelCatalog : ILevelCatalog
{
    /// <inheritdoc/>
    public LevelInfo Get(string levelKey) => LevelInfo.Code(levelKey);
}
