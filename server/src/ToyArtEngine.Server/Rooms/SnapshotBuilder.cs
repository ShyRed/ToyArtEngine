using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Builds one connection's Snapshot against its baseline (M09 contract §9.7) and commits the baseline
/// once the Snapshot was enqueued. Spawns: placed Entities new to the connection (every blob);
/// updates: changed transform, velocity, Level, blobs and removed blob ids; despawns: baseline ids
/// gone from the store; Component names beyond what the connection has. The member's own Entities
/// are never included (Owners only get Corrections). A full Snapshot ignores the baseline.
/// </summary>
internal static class SnapshotBuilder
{
    /// <summary>The Snapshot of <paramref name="member"/> at this Tick; the baseline is not changed.</summary>
    /// <param name="member">The receiving member.</param>
    /// <param name="entities">The Room's Entity store, by Net Id.</param>
    /// <param name="names">The Room's Component name table.</param>
    /// <param name="serverTick">The current Tick.</param>
    /// <param name="serverTimeMs">The server Unix ms of the Tick.</param>
    /// <param name="players">The Room's Players (grace window included).</param>
    /// <returns>The Snapshot to enqueue.</returns>
    public static Snapshot Build(
        RoomMember member, IReadOnlyDictionary<uint, ServerEntity> entities, ComponentNameTable names, uint serverTick, long serverTimeMs, int players)
    {
        ArgumentNullException.ThrowIfNull(member);
        ArgumentNullException.ThrowIfNull(entities);
        ArgumentNullException.ThrowIfNull(names);
        var full = member.NeedsFull;
        var spawns = new List<EntitySpawn>();
        var updates = new List<EntityUpdate>();
        var despawns = new List<uint>();
        var ownerId = member.Player.PlayerId;

        foreach (var entity in entities.Values)
        {
            if (entity.OwnerPlayerId == ownerId || entity.Transform is not { } transform)
            {
                continue;
            }

            if (full || !member.Baseline.TryGetValue(entity.NetId, out var baseline))
            {
                spawns.Add(Spawn(entity, transform));
            }
            else if (Update(entity, transform, baseline) is { } update)
            {
                updates.Add(update);
            }
        }

        if (!full)
        {
            foreach (var netId in member.Baseline.Keys)
            {
                if (!entities.TryGetValue(netId, out var entity) || entity.Transform is null)
                {
                    despawns.Add(netId);
                }
            }
        }

        return new Snapshot
        {
            ServerTick = serverTick,
            ServerTimeMs = serverTimeMs,
            Full = full,
            Players = players,
            ComponentNames = names.EntriesFrom(full ? 0 : member.SentComponentNames),
            Spawns = [.. spawns.OrderBy(spawn => spawn.NetId)],
            Updates = [.. updates.OrderBy(update => update.NetId)],
            Despawns = [.. despawns.Order()],
        };
    }

    /// <summary>Makes <paramref name="snapshot"/> the member's new baseline (call after it was enqueued).</summary>
    /// <param name="member">The member the Snapshot went to.</param>
    /// <param name="snapshot">The enqueued Snapshot.</param>
    /// <param name="entities">The Room's Entity store.</param>
    /// <param name="names">The Room's Component name table.</param>
    public static void Commit(RoomMember member, Snapshot snapshot, IReadOnlyDictionary<uint, ServerEntity> entities, ComponentNameTable names)
    {
        ArgumentNullException.ThrowIfNull(member);
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(entities);
        ArgumentNullException.ThrowIfNull(names);
        if (snapshot.Full)
        {
            member.Baseline.Clear();
        }

        foreach (var netId in snapshot.Despawns)
        {
            member.Baseline.Remove(netId);
        }

        foreach (var spawn in snapshot.Spawns)
        {
            member.Baseline[spawn.NetId] = Capture(entities[spawn.NetId]);
        }

        foreach (var update in snapshot.Updates)
        {
            member.Baseline[update.NetId] = Capture(entities[update.NetId]);
        }

        member.SentComponentNames = names.Count;
        member.NeedsFull = false;
        member.SkippingSinceMs = null;
    }

    private static EntitySpawn Spawn(ServerEntity entity, TransformState transform) => new()
    {
        NetId = entity.NetId,
        OwnerPlayerId = entity.OwnerPlayerId,
        Prefab = entity.Prefab,
        Level = entity.Level,
        Transform = transform.ToNet(),
        Velocity = entity.Velocity.ToNet(),
        Components = entity.AllBlobs(),
    };

    private static EntityUpdate? Update(ServerEntity entity, TransformState transform, EntityBaseline baseline)
    {
        var changedBlobs = new List<ComponentBlob>();
        foreach (var (componentId, state) in entity.Components.OrderBy(entry => entry.Key))
        {
            if (!baseline.ComponentTicks.TryGetValue(componentId, out var sentTick) || sentTick != state.ChangedTick)
            {
                changedBlobs.Add(new ComponentBlob { ComponentId = componentId, Data = state.Data });
            }
        }

        var removed = baseline.ComponentTicks.Keys.Where(componentId => !entity.Components.ContainsKey(componentId)).Order().ToArray();
        var transformChanged = transform != baseline.Transform;
        var velocityChanged = entity.Velocity != baseline.Velocity;
        var levelChanged = !string.Equals(entity.Level, baseline.Level, StringComparison.Ordinal);
        if (!transformChanged && !velocityChanged && !levelChanged && changedBlobs.Count == 0 && removed.Length == 0)
        {
            return null;
        }

        return new EntityUpdate
        {
            NetId = entity.NetId,
            Transform = transformChanged ? transform.ToNet() : null,
            Velocity = velocityChanged ? entity.Velocity.ToNet() : null,
            Level = levelChanged ? entity.Level : null,
            Components = [.. changedBlobs],
            RemovedComponents = removed,
        };
    }

    private static EntityBaseline Capture(ServerEntity entity)
    {
        var baseline = new EntityBaseline
        {
            Transform = entity.Transform ?? default,
            Velocity = entity.Velocity,
            Level = entity.Level,
        };
        foreach (var (componentId, state) in entity.Components)
        {
            baseline.ComponentTicks[componentId] = state.ChangedTick;
        }

        return baseline;
    }
}
