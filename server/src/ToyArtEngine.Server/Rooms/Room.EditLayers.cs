using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Edit Layers of the Room's Game World (M10 contract §10.4, PROC-27): <c>place</c>,
/// <c>remove</c> and <c>modify</c> ops applied to the Entity store at once, sent to every member in
/// an <c>EditOps{full: false}</c> in the Tick they are made, and persisted by the writer. Rule
/// Handlers reach them through <see cref="EditLayers"/>. Room thread only.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The most ops in one <c>EditOps</c> message (the protocol's array limit).</summary>
    public const int MaxEditOpsPerMessage = 4096;

    private static readonly IReadOnlyDictionary<string, byte[]> NoComponents = new Dictionary<string, byte[]>();

    private EditLayerState? _editLayer;
    private EditLayersView? _editLayersView;

    /// <summary>The Game World's Edit Layers as Rule Handlers see them (<c>IGameRoom.Edits</c>).</summary>
    internal IEditLayers EditLayers => _editLayersView ??= new EditLayersView(this);

    private EditLayerState EditLayerData => _editLayer ??= new EditLayerState(_settings.MaxEditOpsPerChunk);

    /// <summary>
    /// B1 (authority): spawns the networked Entity of a <c>place</c> op when the Prefab's root has
    /// <c>networked</c> (Net Id, Stable ID, settings, Chunk index); leaves <paramref name="spawned"/>
    /// null otherwise. Without an implementation placed Entities exist on clients only.
    /// </summary>
    /// <param name="op">The place op.</param>
    /// <param name="spawned">Set to the new Entity.</param>
    partial void SpawnEditLayerEntity(EditOperation op, ref ServerEntity? spawned);

    /// <summary>
    /// B1 (authority): despawns a networked Entity a <c>remove</c> op removes (ownership, Chunk index)
    /// and sets <paramref name="handled"/>. Without an implementation the Entity leaves the store.
    /// </summary>
    /// <param name="entity">The Entity.</param>
    /// <param name="handled">Set to true when despawned.</param>
    partial void DespawnEditLayerEntity(ServerEntity entity, ref bool handled);

    private string PlaceEdit(string prefab, Vector3d position, QuaternionD? rotation, string? stableId, IReadOnlyDictionary<string, byte[]>? components)
    {
        ArgumentException.ThrowIfNullOrEmpty(prefab);
        RequireWorldLoaded();
        if (stableId is not null)
        {
            if (!EditLayerState.IsValidStableId(stableId))
            {
                throw new ArgumentException($"\"{stableId}\" is not a valid Stable ID (lower-case letters, digits and '-', at most 40).", nameof(stableId));
            }

            if (IsKnownStableId(stableId))
            {
                throw new InvalidOperationException($"An Entity with Stable ID \"{stableId}\" already exists in Room {Id}.");
            }
        }

        var id = stableId ?? EditLayerData.NewStableId(IsKnownStableId);
        var chunk = EditLayerData.TryGetHomeChunk(id, out var home) ? home : ChunkKey.FromPosition(position.X, position.Z);
        RequireLoadedEditChunk(chunk);
        var op = AppendEdit(chunk, EditOpKind.Place, id, prefab, position, rotation ?? QuaternionD.Identity, components ?? NoComponents);
        _queuedEntityTicks.Remove(id); // A Stable ID placed again after a remove: its new state is dirty from the start.
        ApplyEditOp(op);
        BroadcastEditOp(op);
        return id;
    }

    private bool RemoveEdit(string stableId)
    {
        RequireWorldLoaded();
        if (!TryFindEditTarget(stableId, out var chunk))
        {
            return false;
        }

        RequireLoadedEditChunk(chunk);
        var op = AppendEdit(chunk, EditOpKind.Remove, stableId, "", null, null, NoComponents);
        ApplyEditOp(op);
        _unsavedRemovals.Add(stableId);
        BroadcastEditOp(op);
        return true;
    }

    private bool ModifyEdit(string stableId, IReadOnlyDictionary<string, byte[]> components)
    {
        ArgumentNullException.ThrowIfNull(components);
        RequireWorldLoaded();
        if (!TryFindEditTarget(stableId, out var chunk))
        {
            return false;
        }

        RequireLoadedEditChunk(chunk);
        var op = AppendEdit(chunk, EditOpKind.Modify, stableId, "", null, null, new Dictionary<string, byte[]>(components, StringComparer.Ordinal));
        ApplyEditOp(op);
        BroadcastEditOp(op);
        return true;
    }

    /// <summary>Applies one op to the Entity store (a new op, or a loaded one on attach).</summary>
    private void ApplyEditOp(EditOperation op)
    {
        switch (op.Kind)
        {
            case EditOpKind.Place:
                ServerEntity? spawned = null;
                SpawnEditLayerEntity(op, ref spawned);
                break;
            case EditOpKind.Remove when FindByStableId(op.StableId) is { } removed:
                var handled = false;
                DespawnEditLayerEntity(removed, ref handled);
                if (!handled)
                {
                    _entities.Remove(removed.NetId);
                }

                break;
            case EditOpKind.Modify when FindByStableId(op.StableId) is { } modified:
                SetComponentBlobs(modified, op.Components);
                break;
        }
    }

    private EditOperation AppendEdit(
        ChunkKey chunk, EditOpKind kind, string stableId, string prefab, Vector3d? position, QuaternionD? rotation, IReadOnlyDictionary<string, byte[]> components)
    {
        try
        {
            return EditLayerData.Append(chunk, kind, stableId, prefab, position, rotation, components);
        }
        catch (ToyArtException exception) when (exception.Code == ToyArtErrorCodes.EditLayerLimit)
        {
            PersistenceLog.EditLayerLimit(_logger, exception.Code, Id, chunk.ToString(), _settings.MaxEditOpsPerChunk);
            throw;
        }
    }

    /// <summary>Sends a new op to every member that has the full Edit Layers; a member without a connection gets them all again later.</summary>
    private void BroadcastEditOp(EditOperation op)
    {
        if (OpenWorldChunks is { } openWorld)
        {
            openWorld.Broadcast(op.Chunk, [op]); // Open World Rooms: only the Chunk's subscribers (M13 §3.3).
            return;
        }

        var message = new EditOps { WorldId = WorldId, Full = false, Ops = [ToWire(op)] };
        foreach (var member in _members.Values)
        {
            if (member.EditOpsSynced && member.Client is { } client)
            {
                client.Send(message);
            }
            else
            {
                member.EditOpsSynced = false;
            }
        }
    }

    /// <summary>
    /// The Chunk of an Entity's next op: its home Chunk once it has an op (every op of one Stable ID
    /// shares a Chunk, so they replay in the order they were made); in an Open World Room a Level
    /// Entity's home is the Chunk of its document position (the Chunk whose load spawns it again);
    /// else where it is now, else the origin Chunk (unplaced). False when no Entity has the Stable ID.
    /// </summary>
    private bool TryFindEditTarget(string stableId, out ChunkKey chunk)
    {
        var entity = FindByStableId(stableId);
        if (entity is null && !EditLayerData.TryGetPlaced(stableId, out _))
        {
            chunk = default;
            return false;
        }

        if (!EditLayerData.TryGetHomeChunk(stableId, out chunk) && !(HostsOpenWorld && TryGetLevelHome(stableId, out chunk)))
        {
            chunk = entity?.Transform is { } transform ? ChunkOf(transform) : default;
            RequireKnownHome(stableId, chunk);
        }

        return true;
    }

    private ChunkKey ChunkOf(TransformState transform)
    {
        var (position, _) = ToWorld(transform);
        return ChunkKey.FromPosition(position.X, position.Z);
    }

    private bool IsKnownStableId(string stableId) => FindByStableId(stableId) is not null || EditLayerData.TryGetPlaced(stableId, out _);

    private ServerEntity? FindByStableId(string stableId)
    {
        if (stableId.Length == 0)
        {
            return null;
        }

        foreach (var entity in _entities.Values)
        {
            if (entity.StableId == stableId)
            {
                return entity;
            }
        }

        return null;
    }

    /// <summary>Stores blobs by Component name on an Entity, declaring names the Room's table lacks.</summary>
    private void SetComponentBlobs(ServerEntity entity, IReadOnlyDictionary<string, byte[]> components)
    {
        foreach (var (name, bytes) in components)
        {
            if (ComponentIdOf(name) is { } componentId)
            {
                entity.Components[componentId] = new ComponentState(bytes, ServerTick);
            }
        }
    }

    /// <summary>The Room's id of a Component name, declared on demand (§10.4); null when the name is invalid or the table is full.</summary>
    private int? ComponentIdOf(string name)
    {
        if (_names.IdOf(name) is { } id)
        {
            return id;
        }

        _names.Declare([name], []);
        return _names.IdOf(name);
    }

    private EditOp ToWire(EditOperation op)
    {
        var components = new List<ComponentBlob>(op.Components.Count);
        foreach (var (name, bytes) in op.Components.OrderBy(entry => entry.Key, StringComparer.Ordinal))
        {
            if (ComponentIdOf(name) is { } componentId)
            {
                components.Add(new ComponentBlob { ComponentId = componentId, Data = bytes });
            }
        }

        return new EditOp
        {
            ChunkX = op.Chunk.X,
            ChunkZ = op.Chunk.Z,
            Seq = op.Seq,
            Kind = op.Kind,
            StableId = op.StableId,
            Prefab = op.Prefab,
            Transform = op.Position is { } position ? ToTransform(position, op.Rotation ?? QuaternionD.Identity).ToNet() : null,
            Components = [.. components],
            Terrain = op.Terrain,
            KitPiece = op.KitPiece,
        };
    }

    private void RequireWorldLoaded()
    {
        if (WorldLoading)
        {
            throw new InvalidOperationException($"The Game World of Room {Id} is still loading; Edit Layers change once it is loaded.");
        }
    }

    /// <summary><see cref="IEditLayers"/> over the Room (Room thread only; checked in Development, TAE8923, §8.3).</summary>
    /// <param name="room">The Room.</param>
    private sealed class EditLayersView(Room room) : IEditLayers
    {
        public IReadOnlyList<EditOperation> All
        {
            get
            {
                room.SyncContext.CheckOnRoomThread();
                return room.EditLayerData.All;
            }
        }

        public string Place(string prefab, Vector3d position, QuaternionD? rotation = null, string? stableId = null, IReadOnlyDictionary<string, byte[]>? components = null)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.PlaceEdit(prefab, position, rotation, stableId, components);
        }

        public bool Remove(string stableId)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.RemoveEdit(stableId);
        }

        public bool Modify(string stableId, IReadOnlyDictionary<string, byte[]> components)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.ModifyEdit(stableId, components);
        }

        public IReadOnlyList<EditOperation> Terrain(TerrainBrush brush)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.TerrainEdit(BrushStrokes.FromMetres(brush));
        }

        public EditOperation PlaceKitPiece(ChunkKey chunk, KitPieceCell cell)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.KitPieceEdit(chunk, KitPieceRules.ToEdit(cell, remove: false))!;
        }

        public EditOperation? RemoveKitPiece(ChunkKey chunk, KitPieceCell cell)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.KitPieceEdit(chunk, KitPieceRules.ToEdit(cell, remove: true));
        }
    }
}
