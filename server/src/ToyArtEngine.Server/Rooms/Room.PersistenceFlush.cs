using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Building persistence batches (M10 contract §10.6): which records are dirty, their immutable
/// copies, and putting them back when the writer reports a failure. A record is dirty when it
/// changed in a later Tick than the one it was last queued in; it stays queued (not dirty) until a
/// failure reverts it.
/// </summary>
internal sealed partial class Room
{
    private readonly Dictionary<string, uint> _queuedEntityTicks = new(StringComparer.Ordinal);
    private readonly List<string> _unsavedRemovals = [];
    private readonly Dictionary<long, InFlightBatch> _inFlight = [];
    private readonly Dictionary<string, PlayerSave> _retrySaves = new(StringComparer.Ordinal);
    private readonly Dictionary<string, long> _departureBatches = new(StringComparer.Ordinal);

    /// <summary>
    /// Builds a batch of every dirty record and hands it to the writer.
    /// <paramref name="allSaves"/> saves every placed member (shutdown); <paramref name="forced"/>
    /// saves that one member even when clean (<c>SaveNow</c>).
    /// </summary>
    private void Flush(bool allSaves, RoomMember? forced, TaskCompletionSource<bool>? completion)
    {
        if (!PersistenceWritable)
        {
            completion?.TrySetResult(false);
            return;
        }

        var names = _names.EntriesFrom(0);
        var entities = new List<PersistedEntity>();
        var entityMarks = new List<(string StableId, uint? Previous)>();
        foreach (var entity in _entities.Values)
        {
            if (!entity.Persist || entity.StableId.Length == 0 || entity.Transform is not { } transform)
            {
                continue;
            }

            var queued = _queuedEntityTicks.TryGetValue(entity.StableId, out var tick) ? tick : (uint?)null;
            if (queued is { } last && LastChangeTick(entity) <= last)
            {
                continue;
            }

            entities.Add(ToPersisted(entity, transform, names));
            entityMarks.Add((entity.StableId, queued));
            _queuedEntityTicks[entity.StableId] = ServerTick;
        }

        var saves = new List<QueuedSave>();
        foreach (var member in _members.Values)
        {
            var save = BuildSave(member, force: allSaves || ReferenceEquals(member, forced));
            if (save is not null)
            {
                saves.Add(save);
                member.QueuedSave = save.Queued;
            }
        }

        foreach (var (key, retry) in _retrySaves)
        {
            saves.Add(new QueuedSave(null, retry, null, default));
            _departureBatches.Remove(key);
        }

        _retrySaves.Clear();
        string[] removals = [.. _unsavedRemovals];
        _unsavedRemovals.Clear();
        var batch = new PersistenceBatch(
            PersistenceBatch.NextId(), WorldId, entities, removals, EditLayerData.TakeUnsaved(), [.. saves.Select(save => save.Save)], OnBatchCommitted)
        {
            StrictEditSeqs = HostsOpenWorld,
            WorldFlags = _worldFlags is { } flags && flags.WorldId == WorldId ? flags.TakeUnsaved() : new Dictionary<string, int>(),
        };
        Enqueue(new InFlightBatch(batch, ServerTick, entityMarks, saves, completion));
        NoteEvictionFlush();
    }

    /// <summary>The member's Player save goes to the writer at once (leave, grace end; §10.5) when it changed since the last one.</summary>
    private void QueueDepartureSave(RoomMember member)
    {
        if (BuildSave(member, force: false) is not { } save)
        {
            return;
        }

        var batch = new PersistenceBatch(PersistenceBatch.NextId(), WorldId, [], [], [], [save.Save], OnBatchCommitted);
        _departureBatches[member.Player.AccountId] = batch.Id;
        Enqueue(new InFlightBatch(batch, ServerTick, [], [save with { Member = null }], null));
    }

    private void Enqueue(InFlightBatch flight)
    {
        if (flight.Batch.IsEmpty)
        {
            flight.Completion?.TrySetResult(true);
            return;
        }

        _inFlight[flight.Batch.Id] = flight;
        if (Writer?.TryEnqueue(flight.Batch) != true)
        {
            _inFlight.Remove(flight.Batch.Id);
            Revert(flight);
            flight.Completion?.TrySetResult(false);
        }
    }

    private void OnBatchCommitted(long batchId, bool succeeded) => Post(new PersistenceCommittedCommand(batchId, succeeded));

    /// <summary>Puts the records of a failed batch back: dirty again, unless a later batch queued them already.</summary>
    private void Revert(InFlightBatch flight)
    {
        if (flight.Batch.WorldId != WorldId)
        {
            // The Room switched Game World since: the records belong to the old one and are no longer
            // tracked, so the whole batch goes to the writer once more (its Player saves included).
            if (!flight.FromPreviousWorld)
            {
                Enqueue(new InFlightBatch(flight.Batch with { Id = PersistenceBatch.NextId() }, ServerTick, [], [], null, FromPreviousWorld: true));
            }

            return;
        }

        foreach (var (stableId, previous) in flight.Entities)
        {
            if (_queuedEntityTicks.TryGetValue(stableId, out var queued) && queued == flight.Tick)
            {
                if (previous is { } tick)
                {
                    _queuedEntityTicks[stableId] = tick;
                }
                else
                {
                    _queuedEntityTicks.Remove(stableId);
                }
            }
        }

        _unsavedRemovals.InsertRange(0, flight.Batch.RemovedEntities);
        if (_worldFlags is { } flags && flags.WorldId == flight.Batch.WorldId)
        {
            flags.ReturnUnsaved(flight.Batch.WorldFlags.Keys);
        }

        EditLayerData.ReturnUnsaved(flight.Batch.EditOps);
        foreach (var save in flight.Saves)
        {
            var account = save.Save.AccountId;
            if (save.Member is { } member)
            {
                if (_members.TryGetValue(member.Player.PlayerId, out var current) && ReferenceEquals(current, member) && member.QueuedSave == save.Queued)
                {
                    member.QueuedSave = save.Previous;
                }
            }
            else if (!_members.Values.Any(other => other.Player.AccountId == account)
                && (!_departureBatches.TryGetValue(account, out var last) || last == flight.Batch.Id))
            {
                _retrySaves[account] = save.Save; // A departed Player: written with the next flush.
            }
        }
    }

    /// <summary>
    /// The member's Player save when it is due (dirty or <paramref name="force"/>); null while the
    /// Player Character is unplaced, while its stored save is loading, or when that load failed
    /// (the stored save must not be overwritten with an empty one).
    /// </summary>
    private QueuedSave? BuildSave(RoomMember member, bool force)
    {
        if (member.IsGuestSeat || !member.SaveLoaded || member.SaveLoadFailed)
        {
            return null; // A guest seat keeps no Player Save (ADR 0102).
        }

        if (!_entities.TryGetValue(member.NetId, out var character) || character.Transform is not { } transform)
        {
            return null;
        }

        IReadOnlyList<InventorySlotState>? slots = null;
        uint revision = 0;
        ReadSaveInventory(member, ref slots, ref revision);
        var fingerprint = new SaveFingerprint(character.TransformChangedTick, revision, member.PlayerData.Version);
        if (!force && member.QueuedSave == fingerprint)
        {
            return null;
        }

        var (position, rotation) = ToWorld(transform);
        var save = new PlayerSave(member.Player.AccountId, WorldId, Level, position, rotation, slots ?? member.SavedInventory, member.PlayerData.Snapshot());
        return new QueuedSave(member, save, member.QueuedSave, fingerprint);
    }

    /// <summary>Persisted states replace the Level transforms and blobs of their networked Entities (§10.3).</summary>
    private void ApplyPersistedStates(IReadOnlyList<PersistedEntity> states)
    {
        var byStableId = new Dictionary<string, PersistedEntity>(StringComparer.Ordinal);
        foreach (var state in states)
        {
            byStableId[state.StableId] = state;
        }

        foreach (var entity in _entities.Values)
        {
            if (!entity.Persist || entity.StableId.Length == 0 || !byStableId.TryGetValue(entity.StableId, out var state))
            {
                continue;
            }

            entity.Transform = ToTransform(state.Position, state.Rotation);
            entity.TransformChangedTick = ServerTick;
            SetComponentBlobs(entity, state.Components);
        }
    }

    private PersistedEntity ToPersisted(ServerEntity entity, TransformState transform, ComponentName[] names)
    {
        var (position, rotation) = ToWorld(transform);
        var components = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        foreach (var (componentId, state) in entity.Components)
        {
            if (componentId >= 1 && componentId <= names.Length)
            {
                components[names[componentId - 1].Name] = state.Data;
            }
        }

        return new PersistedEntity(entity.StableId, entity.Prefab, ChunkKey.FromPosition(position.X, position.Z), position, rotation, components);
    }

    private static uint LastChangeTick(ServerEntity entity)
    {
        var tick = entity.TransformChangedTick;
        foreach (var state in entity.Components.Values)
        {
            tick = Math.Max(tick, state.ChangedTick);
        }

        return tick;
    }

    /// <summary>A stored transform in metres and as a quaternion.</summary>
    private (Vector3d Position, QuaternionD Rotation) ToWorld(TransformState transform)
    {
        var (x, y, z) = Quantization.DequantizePosition(transform.ToNet(), _settings.ChunkSizeMeters);
        var (qx, qy, qz, qw) = Quantization.DequantizeRotation(transform.Rotation);
        return (new Vector3d(x, y, z), new QuaternionD(qx, qy, qz, qw));
    }

    /// <summary>A position in metres and a rotation as a stored (quantized) transform.</summary>
    private TransformState ToTransform(Vector3d position, QuaternionD rotation)
    {
        var net = Quantization.QuantizePosition(position.X, position.Y, position.Z, _settings.ChunkSizeMeters);
        net.Rotation = Quantization.QuantizeRotation(rotation.X, rotation.Y, rotation.Z, rotation.W);
        return TransformState.From(net);
    }

    /// <summary>One Player save in a batch, with what to restore on failure.</summary>
    /// <param name="Member">The member it belongs to; null for a departed Player.</param>
    /// <param name="Save">The save.</param>
    /// <param name="Previous">The member's <see cref="RoomMember.QueuedSave"/> before this batch.</param>
    /// <param name="Queued">The fingerprint this batch saved.</param>
    private sealed record QueuedSave(RoomMember? Member, PlayerSave Save, SaveFingerprint? Previous, SaveFingerprint Queued);

    /// <summary>A batch the writer has not confirmed yet.</summary>
    /// <param name="Batch">The batch.</param>
    /// <param name="Tick">The Tick it was built in.</param>
    /// <param name="Entities">Each Entity's Stable ID and the Tick it was queued in before (null when never).</param>
    /// <param name="Saves">The Player saves.</param>
    /// <param name="Completion">Completed with the outcome (<c>SaveNow</c>); null when nobody waits.</param>
    /// <param name="FromPreviousWorld">True for the retry of a failed batch of a Game World the Room left: not retried again.</param>
    private sealed record InFlightBatch(
        PersistenceBatch Batch,
        uint Tick,
        IReadOnlyList<(string StableId, uint? Previous)> Entities,
        IReadOnlyList<QueuedSave> Saves,
        TaskCompletionSource<bool>? Completion,
        bool FromPreviousWorld = false);
}
