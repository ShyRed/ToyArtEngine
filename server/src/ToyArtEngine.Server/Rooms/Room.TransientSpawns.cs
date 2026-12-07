using System.Globalization;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Transient networked Entities (M16 contract §18.4): <c>IRoomEntities.Spawn</c> creates one with a
/// Stable ID of its own (<c>&lt;prefix&gt;-&lt;n&gt;</c>), placed at once and never persisted;
/// <c>Despawn</c> removes any networked Entity (a Level Entity returns on the next Room start).
/// Members see both through their Snapshots. A Level change despawns every transient Entity with the
/// other Level Entities. Room thread only.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The Stable ID prefix of a transient Entity spawned without one.</summary>
    public const string DefaultTransientPrefix = "t";

    /// <summary>
    /// The longest <c>-&lt;n&gt;</c> a transient Stable ID can end with: the counter is a uint shared by
    /// every spawn of the Room and never reset, so a prefix must leave room for its widest value.
    /// </summary>
    internal static readonly string LongestTransientSuffix = "-" + uint.MaxValue.ToString(CultureInfo.InvariantCulture);

    private uint _nextTransientId = 1;

    /// <summary>The number the next transient Stable ID gets (tests move it to check wide numbers).</summary>
    internal uint NextTransientId
    {
        get => _nextTransientId;
        set => _nextTransientId = value;
    }

    /// <summary>Spawns a transient networked Entity; returns its Net Id.</summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <param name="position">The position in metres.</param>
    /// <param name="rotation">The rotation (identity when null).</param>
    /// <param name="options">The options (defaults when null).</param>
    /// <param name="spawnedBy">The Level Spawner's Stable ID, or null.</param>
    /// <returns>The Net Id.</returns>
    internal uint SpawnTransient(string prefab, Vector3d position, QuaternionD? rotation, SpawnOptions? options, string? spawnedBy = null)
    {
        ArgumentException.ThrowIfNullOrEmpty(prefab);
        var settings = options ?? new SpawnOptions();
        var prefix = settings.StableIdPrefix ?? DefaultTransientPrefix;
        string stableId;
        do
        {
            stableId = prefix + "-" + _nextTransientId.ToString(CultureInfo.InvariantCulture);
            _nextTransientId++;
        }
        while (EntityByStableId(stableId) is not null || FindByStableId(stableId) is not null);

        if (!EditLayerState.IsValidStableId(stableId))
        {
            throw new ArgumentException($"\"{prefix}\" does not make a valid Stable ID (lower-case letters, digits and '-', at most 40 in all).", nameof(options));
        }

        var entity = SpawnNetworked(stableId, prefab, position, rotation ?? QuaternionD.Identity, new World.NetworkedSettings(settings.Delegated, settings.Transferable, Persist: false), null, CurrentTimeMs)!;
        entity.Transient = true;
        entity.SpawnedBy = spawnedBy;
        return entity.NetId;
    }

    /// <summary>Removes a networked Entity by Net Id (not a Player Character); members see a despawn.</summary>
    /// <param name="netId">The Net Id.</param>
    /// <returns>False when unknown or a Player Character.</returns>
    internal bool DespawnEntity(uint netId)
    {
        if (!_entities.TryGetValue(netId, out var entity) || entity.IsPlayerCharacter)
        {
            return false;
        }

        _entities.Remove(netId);
        if (entity.StableId.Length > 0 && _netIdByStableId.TryGetValue(entity.StableId, out var bound) && bound == netId)
        {
            _netIdByStableId.Remove(entity.StableId);
        }

        return true;
    }
}
