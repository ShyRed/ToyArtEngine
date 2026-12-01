using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Server spawns (M10 contract §5.3, §5.4, NET-27): the networked Entities of the Level (bound by
/// Stable ID, minus those the Game World's Edit Layer removed, plus networked Prefabs it placed, with
/// persisted states applied), and the Player Character's placement: a Player save of this Level,
/// else the Level's spawn points in round-robin order, else unplaced (M09).
/// </summary>
internal sealed partial class Room
{
    private readonly Dictionary<string, uint> _netIdByStableId = new(StringComparer.Ordinal);
    private int _nextSpawnPoint;

    /// <summary>The Level as the server read it (code Level until the Room started).</summary>
    internal LevelInfo LevelInfo { get; private set; } = LevelInfo.Code("");

    /// <summary>The stored networked Entity with <paramref name="stableId"/>, or null.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <returns>The Entity.</returns>
    internal ServerEntity? EntityByStableId(string stableId) =>
        _netIdByStableId.TryGetValue(stableId, out var netId) && _entities.TryGetValue(netId, out var entity) && entity.StableId == stableId ? entity : null;

    /// <summary>
    /// Creates a networked Entity (a Level entry, or an Edit Layer <c>place</c> of a networked Prefab):
    /// Owner 0 until delegated or requested. Replaces nothing: an existing Stable ID returns null.
    /// </summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="prefab">The Prefab ("" when none).</param>
    /// <param name="position">The position in metres.</param>
    /// <param name="rotation">The rotation.</param>
    /// <param name="settings">The <c>networked</c> fields.</param>
    /// <param name="components">Component blobs (save encoding) by name, or null.</param>
    /// <param name="nowMs">The server time.</param>
    /// <returns>The new Entity, or null.</returns>
    internal ServerEntity? SpawnNetworked(
        string stableId, string prefab, Vector3d position, QuaternionD rotation, NetworkedSettings settings, IReadOnlyDictionary<string, byte[]>? components, long nowMs)
    {
        ArgumentNullException.ThrowIfNull(settings);
        if (stableId.Length == 0 || EntityByStableId(stableId) is not null)
        {
            return null;
        }

        var netId = _nextNetId++;
        var entity = new ServerEntity(netId, 0, ServerTick)
        {
            StableId = stableId,
            Prefab = prefab,
            Level = Level,
            Delegated = settings.Delegated,
            Transferable = settings.Transferable,
            Persist = settings.Persist,
        };
        Place(entity, Quantize(position, rotation), nowMs);
        SetBlobs(entity, components);
        _entities[netId] = entity;
        _netIdByStableId[stableId] = netId;
        return entity;
    }

    /// <summary>Removes the networked Entity with <paramref name="stableId"/> (an Edit Layer <c>remove</c>); members see a despawn.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <returns>False when there is none.</returns>
    internal bool DespawnNetworked(string stableId)
    {
        if (EntityByStableId(stableId) is not { } entity)
        {
            return false;
        }

        _entities.Remove(entity.NetId);
        _netIdByStableId.Remove(stableId);
        return true;
    }

    /// <summary>Sets Component blobs (save encoding, by name) on a stored Entity; names join the Room's table.</summary>
    /// <param name="entity">The Entity.</param>
    /// <param name="components">Blobs by Component name, or null.</param>
    internal void SetBlobs(ServerEntity entity, IReadOnlyDictionary<string, byte[]>? components)
    {
        ArgumentNullException.ThrowIfNull(entity);
        foreach (var (name, data) in components ?? new Dictionary<string, byte[]>())
        {
            var rejected = new List<string>();
            _names.Declare([name], rejected);
            if (_names.IdOf(name) is { } componentId && data.Length <= _settings.MaxComponentBytes
                && (entity.Components.Count < MaxComponentsPerEntity || entity.Components.ContainsKey(componentId)))
            {
                entity.Components[componentId] = new ComponentState(data, ServerTick);
            }
        }
    }

    /// <summary>
    /// Creates the Level's networked Entities with the Game World applied: Edit ops in order (a
    /// <c>remove</c> drops a Level Entity, a <c>place</c> of a networked Prefab adds one, a
    /// <c>modify</c> sets blobs), then persisted states of <c>persist</c> Entities.
    /// </summary>
    private void SpawnLevelEntities(LevelInfo info, GameWorldData? world, long nowMs)
    {
        var present = new Dictionary<string, (string Prefab, Vector3d Position, QuaternionD Rotation, NetworkedSettings Settings, Dictionary<string, byte[]> Blobs)>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var entry in info.NetworkedEntities)
        {
            if (present.TryAdd(entry.StableId, (entry.Prefab, entry.Position, entry.Rotation, entry.Settings, new Dictionary<string, byte[]>(StringComparer.Ordinal))))
            {
                order.Add(entry.StableId);
            }
        }

        foreach (var op in world?.EditOps ?? [])
        {
            switch (op.Kind)
            {
                case EditOpKind.Remove:
                    present.Remove(op.StableId);
                    break;
                case EditOpKind.Place when Services.Levels.PrefabNetworking(op.Prefab) is { } settings:
                    present[op.StableId] = (op.Prefab, op.Position ?? default, op.Rotation ?? QuaternionD.Identity, settings, new Dictionary<string, byte[]>(op.Components, StringComparer.Ordinal));
                    order.Add(op.StableId);
                    break;
                case EditOpKind.Modify when present.TryGetValue(op.StableId, out var modified):
                    foreach (var (name, data) in op.Components)
                    {
                        modified.Blobs[name] = data;
                    }

                    break;
            }
        }

        var persisted = (world?.Entities ?? []).ToDictionary(entity => entity.StableId, StringComparer.Ordinal);
        foreach (var stableId in order.Distinct(StringComparer.Ordinal))
        {
            if (!present.TryGetValue(stableId, out var entry))
            {
                continue;
            }

            if (entry.Settings.Persist && persisted.TryGetValue(stableId, out var state))
            {
                entry = (entry.Prefab, state.Position, state.Rotation, entry.Settings, new Dictionary<string, byte[]>(state.Components, StringComparer.Ordinal));
            }

            SpawnNetworked(stableId, entry.Prefab, entry.Position, entry.Rotation, entry.Settings, entry.Blobs, nowMs);
        }
    }

    /// <summary>Removes every networked Entity and unplaces every Player Character (Level change step 3).</summary>
    private void DespawnLevel()
    {
        foreach (var netId in _entities.Values.Where(entity => entity.IsLevelBound).Select(entity => entity.NetId).ToList())
        {
            _entities.Remove(netId);
        }

        _netIdByStableId.Clear();
        foreach (var entity in _entities.Values.Where(entity => entity.IsPlayerCharacter))
        {
            entity.Transform = null;
            entity.Level = "";
            entity.StepTick = null;
            entity.StepStartTransform = null;
        }

        _nextSpawnPoint = 0;
    }

    /// <summary>
    /// A new member (before <c>RoomJoined</c>, which carries the spawn and the host): during a Level
    /// change it follows step 4 like everyone else (no spawn until its <c>LevelStart</c>); otherwise its
    /// Player Character is placed now.
    /// </summary>
    partial void OnMemberJoinedAuthority(RoomMember member, long nowMs)
    {
        UpdateHost(excludePlayerId: 0);
        if (LevelFlow is LevelFlowPhase.Waiting or LevelFlowPhase.Started)
        {
            member.AwaitingLevelStart = true;
            member.LevelReady = false;
            LoadSaveIfNeeded(member);
            return;
        }

        PlaceCharacter(member, nowMs);
    }

    /// <summary>
    /// The host (§11.1): the Player of the Account that created the Room; if it is not a member, the
    /// member who joined earliest (ties: lowest Player id); 0 when the Room is empty.
    /// </summary>
    /// <param name="excludePlayerId">A member that is leaving (0 = none).</param>
    private void UpdateHost(int excludePlayerId)
    {
        RoomMember? creator = null;
        RoomMember? earliest = null;
        foreach (var member in _members.Values)
        {
            if (member.Player.PlayerId == excludePlayerId)
            {
                continue;
            }

            if (creator is null && string.Equals(member.Player.AccountId, CreatedBy, StringComparison.Ordinal))
            {
                creator = member;
            }

            if (earliest is null || member.JoinedAtMs < earliest.JoinedAtMs
                || (member.JoinedAtMs == earliest.JoinedAtMs && member.Player.PlayerId < earliest.Player.PlayerId))
            {
                earliest = member;
            }
        }

        HostPlayerId = (creator ?? earliest)?.Player.PlayerId ?? 0;
    }

    /// <summary>
    /// Places the member's Player Character (§5.4): its Player save of this Level, else the next spawn
    /// point of the Level's spawn point name (round robin per Room), else leaves it unplaced. A code
    /// Level never places (M09).
    /// </summary>
    private void PlaceCharacter(RoomMember member, long nowMs)
    {
        if (!LevelInfo.FromDocument || !_entities.TryGetValue(member.NetId, out var character))
        {
            return;
        }

        if (member.JoinedSave is { } save && save.Level == Level)
        {
            Place(character, Quantize(save.Position, save.Rotation), nowMs);
            return;
        }

        var points = LevelInfo.SpawnPoints.Where(point => point.Name == LevelInfo.SpawnPointName).ToList();
        if (points.Count > 0)
        {
            var point = points[_nextSpawnPoint++ % points.Count];
            Place(character, Quantize(point.Position, point.Rotation), nowMs);
        }
    }

    /// <summary>Sets a server-chosen transform: the next owned update is checked against it like any other (no exemption).</summary>
    private void Place(ServerEntity entity, TransformState transform, long nowMs)
    {
        entity.Transform = transform;
        entity.TransformChangedTick = ServerTick;
        entity.Level = Level;
        entity.LevelChangedTick = ServerTick;
        entity.LastAcceptedTimeMs = nowMs;
        entity.StepTick = null;
        entity.StepStartTransform = null;
    }

    private TransformState Quantize(Vector3d position, QuaternionD rotation)
    {
        var transform = Quantization.QuantizePosition(position.X, position.Y, position.Z, _settings.ChunkSizeMeters);
        transform.Rotation = Quantization.QuantizeRotation(rotation.X, rotation.Y, rotation.Z, rotation.W);
        return TransformState.From(transform);
    }
}
