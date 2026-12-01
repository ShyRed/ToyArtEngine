namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Interest Management (M10 contract §7.1, ADR 0076): a member's centre is the Chunk of its Player
/// Character; Entities in Chunks within Chebyshev distance <c>InterestRadius</c> are relevant, those at
/// distance ≥ 2 are the far tier, sent every <c>FarUpdateInterval</c>-th Tick. A member without a
/// placed Player Character has nothing relevant (its own Entities are never sent to it anyway).
/// <c>Realtime:Interest:Enabled = false</c> sends everything to everyone (M09), and so does a code
/// Level, which keeps M09's behaviour (invariant 8).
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
        scope.Relevant.Clear();
        scope.Far.Clear();
        scope.SendFar = ServerTick % (uint)Math.Max(1, _settings.FarUpdateInterval) == 0;
        if (!_entities.TryGetValue(member.NetId, out var character) || character.Transform is not { } centre)
        {
            _metrics.RecordInterestRelevant(0);
            return scope;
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

                var far = Math.Max(Math.Abs(dx), Math.Abs(dz)) >= FarTierDistance;
                foreach (var netId in _chunkIndex.In(chunkId))
                {
                    scope.Relevant.Add(netId);
                    if (far)
                    {
                        scope.Far.Add(netId);
                    }
                }
            }
        }

        _metrics.RecordInterestRelevant(scope.Relevant.Count);
        return scope;
    }
}
