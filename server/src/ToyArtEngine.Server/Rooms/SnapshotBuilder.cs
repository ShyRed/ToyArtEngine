using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Builds one connection's Snapshot against its baseline (M09 contract §9.7, M10 §7.1) and commits
/// the baseline once the Snapshot was enqueued. Spawns: placed relevant Entities new to the
/// connection (every blob, the Stable ID); updates: changed transform, velocity, Level, blobs,
/// removed blob ids and Owner; despawns: baseline ids gone from the store or out of interest;
/// Component names beyond what the connection has. The member's own Entities are never included
/// (Owners only get Corrections). A full Snapshot ignores the baseline. With an
/// <see cref="InterestScope"/>, only relevant Entities are sent, and updates only in the Ticks their
/// relevance tier is due (M13 §15). With a <see cref="SendBudget"/> (ADR 0091), updates are written
/// nearest first while the budget lasts; the rest wait with their baseline unchanged, so the next
/// delta carries all their changes. Spawns, despawns and owner changes are never delayed.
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
    /// <param name="interest">The member's relevant Entities, or null to send everything (interest off, M09).</param>
    /// <param name="budget">The member's send budget, or null for no budget; its <see cref="SendBudget.Planned"/> cost and <see cref="SendBudget.Deferred"/> count are set.</param>
    /// <returns>The Snapshot to enqueue.</returns>
    public static Snapshot Build(
        RoomMember member,
        IReadOnlyDictionary<uint, ServerEntity> entities,
        ComponentNameTable names,
        uint serverTick,
        long serverTimeMs,
        int players,
        InterestScope? interest = null,
        SendBudget? budget = null)
    {
        ArgumentNullException.ThrowIfNull(member);
        ArgumentNullException.ThrowIfNull(entities);
        ArgumentNullException.ThrowIfNull(names);
        var full = member.NeedsFull;
        var spawns = new List<EntitySpawn>();
        var updates = new List<EntityUpdate>();
        var candidates = new List<(int Distance, EntityUpdate Update)>();
        var despawns = new List<uint>();

        foreach (var entity in entities.Values)
        {
            // The Owner gets its own networked Entities as spawns (so it can bind them by Stable ID)
            // and as owner changes only; its Player Character and other unbound Entities not at all.
            var owned = member.IsConnectionPlayer(entity.OwnerPlayerId); // Its own or a guest seat's of its connection (M20 §11.3).
            if ((owned && !entity.IsLevelBound) || entity.Transform is not { } transform
                || (interest is not null && !owned && !interest.Relevant.Contains(entity.NetId)))
            {
                continue;
            }

            if (full || !member.Baseline.TryGetValue(entity.NetId, out var baseline))
            {
                spawns.Add(Spawn(entity, transform));
                continue;
            }

            var ownerChanged = member.SentOwners.TryGetValue(entity.NetId, out var sentOwner) && sentOwner != entity.OwnerPlayerId;
            if (owned && !ownerChanged)
            {
                continue; // The Owner simulates it: its own state needs no echo.
            }

            var delayed = interest is not null && interest.Delayed.Contains(entity.NetId);
            if ((delayed && !ownerChanged) || Update(entity, transform, baseline, ownerChanged) is not { } update)
            {
                continue;
            }

            if (ownerChanged)
            {
                updates.Add(update); // Never delayed, never deferred.
            }
            else
            {
                candidates.Add((interest?.Distance.GetValueOrDefault(entity.NetId) ?? 0, update));
            }
        }

        if (!full)
        {
            foreach (var netId in member.Baseline.Keys)
            {
                if (!entities.TryGetValue(netId, out var entity) || entity.Transform is null
                    || (interest is not null && !member.IsConnectionPlayer(entity.OwnerPlayerId) && !interest.Relevant.Contains(netId)))
                {
                    despawns.Add(netId);
                }
            }
        }

        var componentNames = names.EntriesFrom(full ? 0 : member.SentComponentNames);
        AddWithinBudget(candidates, updates, budget, spawns, despawns.Count, componentNames);
        return new Snapshot
        {
            ServerTick = serverTick,
            ServerTimeMs = serverTimeMs,
            Full = full,
            Players = players,
            ComponentNames = componentNames,
            Spawns = [.. spawns.OrderBy(spawn => spawn.NetId)],
            Updates = [.. updates.OrderBy(update => update.NetId)],
            Despawns = [.. despawns.Order()],
        };
    }

    /// <summary>
    /// Adds the tier-due updates nearest first while <paramref name="budget"/> has tokens for them
    /// (after what must go anyway: spawns, despawns, owner changes, names); the first that does not
    /// fit and every farther one wait. Without a budget every update goes.
    /// </summary>
    private static void AddWithinBudget(
        List<(int Distance, EntityUpdate Update)> candidates, List<EntityUpdate> updates, SendBudget? budget, List<EntitySpawn> spawns, int despawns, ComponentName[] names)
    {
        if (budget is null)
        {
            updates.AddRange(candidates.Select(candidate => candidate.Update));
            return;
        }

        var cost = WireSize.SnapshotOverhead + WireSize.Of(names) + (despawns * 5);
        foreach (var spawn in spawns)
        {
            cost += WireSize.Of(spawn);
        }

        foreach (var update in updates)
        {
            cost += WireSize.Of(update);
        }

        candidates.Sort((a, b) => a.Distance != b.Distance ? a.Distance.CompareTo(b.Distance) : a.Update.NetId.CompareTo(b.Update.NetId));
        var deferred = 0;
        foreach (var (_, update) in candidates)
        {
            var size = WireSize.Of(update);
            if (deferred > 0 || budget.Tokens - cost < size)
            {
                deferred++;
                continue;
            }

            cost += size;
            updates.Add(update);
        }

        budget.Planned = cost;
        budget.Deferred = deferred;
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
            member.SentOwners.Clear();
        }

        foreach (var netId in snapshot.Despawns)
        {
            member.Baseline.Remove(netId);
            member.SentOwners.Remove(netId);
        }

        foreach (var spawn in snapshot.Spawns)
        {
            member.Baseline[spawn.NetId] = Capture(entities[spawn.NetId]);
            member.SentOwners[spawn.NetId] = spawn.OwnerPlayerId;
        }

        foreach (var update in snapshot.Updates)
        {
            var entity = entities[update.NetId];
            member.Baseline[update.NetId] = Capture(entity);
            member.SentOwners[update.NetId] = entity.OwnerPlayerId;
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
        StableId = entity.StableId,
    };

    private static EntityUpdate? Update(ServerEntity entity, TransformState transform, EntityBaseline baseline, bool ownerChanged)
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
        if (!transformChanged && !velocityChanged && !levelChanged && !ownerChanged && changedBlobs.Count == 0 && removed.Length == 0)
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
            Owner = ownerChanged ? entity.OwnerPlayerId : null,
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
