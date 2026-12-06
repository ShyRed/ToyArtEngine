namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Interest Management (M10 contract §7.1, ADR 0076) with relevance tiers (M13 §15, ADR 0091): a
/// member's centre is the Chunk of its Player Character; Entities in Chunks within Chebyshev distance
/// <c>InterestRadius</c> are relevant. Updates go every Tick at distance ≤ 1, every
/// <c>FarUpdateInterval</c>-th Tick at distance 2 and every <c>DistantUpdateInterval</c>-th Tick beyond.
/// A member without a placed Player Character has nothing relevant (its own Entities are never sent to
/// it anyway). <c>Realtime:Interest:Enabled = false</c> sends everything to everyone (M09), and so does
/// a code Level, which keeps M09's behaviour (invariant 8).
/// </summary>
internal sealed partial class Room
{
    /// <summary>The nearest Chunk distance of the far tier.</summary>
    public const int FarTierDistance = 2;

    private readonly ChunkIndex _chunkIndex = new();

    /// <summary>The Room's Chunk index (tick thread and tests only).</summary>
    internal ChunkIndex ChunkIndex => _chunkIndex;

    /// <summary>Updates the Chunk index from the store (once per Tick, before Snapshots).</summary>
    private void SyncChunkIndex() => _chunkIndex.Sync(_entities);

    /// <summary>The member's interest for this Tick, or null when Interest Management is off.</summary>
    private InterestScope? InterestOf(RoomMember member)
    {
        if (!_settings.InterestEnabled || !LevelInfo.FromDocument)
        {
            return null;
        }

        var scope = member.Interest;
        scope.Clear();
        AddInterestAround(scope, member.NetId);
        foreach (var guest in member.GuestMembers)
        {
            AddInterestAround(scope, guest.NetId); // One connection, one Snapshot: centred on every Character it drives (M20 §11.3).
        }

        _metrics.RecordInterestRelevant(scope.Relevant.Count);
        return scope;
    }

    /// <summary>
    /// Adds the Entities around the Player Character <paramref name="characterNetId"/> to
    /// <paramref name="scope"/>; an Entity near several Characters keeps its nearest distance and is
    /// delayed only when no Character makes it due. An unplaced Character adds nothing.
    /// </summary>
    private void AddInterestAround(InterestScope scope, uint characterNetId)
    {
        if (!_entities.TryGetValue(characterNetId, out var character) || character.Transform is not { } centre)
        {
            return;
        }

        var radius = _settings.InterestRadius;
        for (var dx = -radius; dx <= radius; dx++)
        {
            for (var dz = -radius; dz <= radius; dz++)
            {
                var chunkId = ChunkIndex.IdOf(centre.ChunkX + dx, centre.ChunkZ + dz);
                if (chunkId == ChunkIndex.None)
                {
                    continue;
                }

                var distance = Math.Max(Math.Abs(dx), Math.Abs(dz));
                var due = InterestScope.IsDue(distance, ServerTick, _settings.FarUpdateInterval, _settings.OpenWorld.DistantUpdateInterval);
                foreach (var netId in _chunkIndex.In(chunkId))
                {
                    var added = scope.Relevant.Add(netId);
                    if (added || distance < scope.Distance[netId])
                    {
                        scope.Distance[netId] = distance;
                    }

                    if (due)
                    {
                        scope.Delayed.Remove(netId);
                    }
                    else if (added)
                    {
                        scope.Delayed.Add(netId);
                    }
                }
            }
        }
    }
}
