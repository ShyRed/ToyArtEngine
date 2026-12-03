using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Chunk requests (M13 contract §12, SEC-17, ADR 0087): each want is checked in order (an Open World
/// Room, inside the bounds, within the low-detail radius plus <c>RequestSlack</c> of the member's
/// server-known centre, room in the member's queue of <c>MaxQueuedRequests</c>), refused with
/// <c>ChunkRefused</c> or queued; a refused want never starts a generation, a repeated one merges. Each
/// Tick a member's queue is served <c>now</c> first, then nearest first, at most
/// <c>MaxChunkRepliesPerTick</c> replies, drawing from the send budget (at least one <c>now</c> reply
/// per Tick); a want whose slot is Loading waits without blocking the others.
/// </summary>
internal sealed partial class Room
{
    partial void ApplyChunkRequest(ChunkRequestCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member))
        {
            return;
        }

        foreach (var want in command.Message.Wants)
        {
            QueueWant(member, command.Client, want);
        }
    }

    partial void ApplyChunkRelease(ChunkReleaseCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member))
        {
            return;
        }

        foreach (var released in command.Message.Chunks)
        {
            var chunk = new ChunkKey(released.ChunkX, released.ChunkZ);
            member.Subscriptions.Remove(chunk);
            member.ChunkQueue.Remove(chunk);
        }
    }

    private void QueueWant(RoomMember member, IRoomClient client, ChunkWant want)
    {
        var options = _settings.OpenWorld;
        if (OpenWorldSetting is not { } setting)
        {
            RefuseWant(member, client, want, ChunkRefusalReason.NotOpenWorld, ServerErrors.NotOpenWorld($"The Level \"{Level}\" of Room {Id}"));
            return;
        }

        if (ChunkIndex.IdOf(want.ChunkX, want.ChunkZ) == ChunkIndex.None || setting.Bounds?.Contains(new ChunkKey(want.ChunkX, want.ChunkZ)) == false)
        {
            RefuseWant(member, client, want, ChunkRefusalReason.OutOfBounds, ServerErrors.ChunkOutOfBounds($"{want.ChunkX},{want.ChunkZ}"));
            return;
        }

        var chunk = new ChunkKey(want.ChunkX, want.ChunkZ);
        var limit = setting.Rings.LowDetail + options.RequestSlack;
        var distance = Distance(CentreOf(member), chunk);
        if (distance > limit)
        {
            RefuseWant(member, client, want, ChunkRefusalReason.OutOfRange, ServerErrors.ChunkRequestOutOfRange(chunk.ToString(), distance, limit));
            return;
        }

        if (member.ChunkQueue.TryGetValue(chunk, out var queued))
        {
            queued.Merge(want);
            EnsureSlot(chunk, PriorityOf(queued.Priority));
            _metrics.RecordOpenWorldRequest("merged");
            return;
        }

        if (member.ChunkQueue.Count >= options.MaxQueuedRequests)
        {
            RefuseWant(member, client, want, ChunkRefusalReason.QueueFull, ServerErrors.ChunkRequestQueueFull(member.ChunkQueue.Count));
            return;
        }

        member.ChunkQueue[chunk] = new QueuedChunkWant(chunk, want);
        EnsureSlot(chunk, PriorityOf(want.Priority));
        _metrics.RecordOpenWorldRequest("queued");
    }

    private void RefuseWant(RoomMember member, IRoomClient client, ChunkWant want, ChunkRefusalReason reason, ToyArtException error)
    {
        OpenWorldLog.ChunkRefused(_logger, error.Code, Id, want.ChunkX, want.ChunkZ, member.Player.PlayerId, error.What);
        _metrics.RecordOpenWorldRequest(reason.ToString());
        client.Send(new ChunkRefused { ChunkX = want.ChunkX, ChunkZ = want.ChunkZ, Detail = want.Detail, Reason = reason, Code = error.Code });
    }

    /// <summary>Drops queued wants and subscriptions farther than the low-detail radius plus the slack from the member's centre (§12.2; no message).</summary>
    private void DropDistantRequests()
    {
        var limit = OpenWorldSetting!.Rings.LowDetail + _settings.OpenWorld.RequestSlack;
        foreach (var member in _members.Values)
        {
            var centre = CentreOf(member);
            member.Subscriptions.RemoveWhere(chunk => Distance(centre, chunk) > limit);
            foreach (var chunk in member.ChunkQueue.Keys.Where(chunk => Distance(centre, chunk) > limit).ToList())
            {
                member.ChunkQueue.Remove(chunk);
            }
        }
    }

    private void ServeChunkQueues(long nowMs)
    {
        var options = _settings.OpenWorld;
        foreach (var member in _members.Values)
        {
            if (member.ChunkQueue.Count == 0 || member.Client is not { } client || !ReferenceEquals(member.Player.Room, this))
            {
                continue;
            }

            if (options.BandwidthEnabled)
            {
                member.Budget.Refill(nowMs, options.BandwidthBytesPerSecond);
            }

            var centre = CentreOf(member);
            var ordered = member.ChunkQueue.Values
                .OrderBy(want => want.Priority == ChunkPriority.Now ? 0 : 1)
                .ThenBy(want => Distance(centre, want.Chunk))
                .ThenBy(want => want.Chunk.X)
                .ThenBy(want => want.Chunk.Z)
                .ToList();
            var replies = 0;
            foreach (var want in ordered)
            {
                if (replies >= options.MaxChunkRepliesPerTick)
                {
                    break;
                }

                if (!_slots.TryGetValue(want.Chunk, out var slot))
                {
                    EnsureSlot(want.Chunk, PriorityOf(want.Priority)); // Evicted meanwhile: loads again.
                    continue;
                }

                if (slot.State == OpenWorldChunkState.Loading)
                {
                    continue;
                }

                var starved = replies == 0 && want.Priority == ChunkPriority.Now;
                if (options.BandwidthEnabled && member.Budget.Available <= 0 && !starved)
                {
                    break;
                }

                member.ChunkQueue.Remove(want.Chunk);
                replies++;
                if (slot.Failed)
                {
                    ReplyUnavailable(client, want, slot);
                    continue;
                }

                if (want.Detail == ChunkDetail.Full)
                {
                    ReplyFull(member, client, want, slot);
                    SetState(slot, OpenWorldChunkState.Active, nowMs); // Subscribed now: editable before the next activity check.
                }
                else
                {
                    ReplyLow(member, client, want, slot);
                }
            }
        }

        foreach (var failed in _slots.Values.Where(slot => slot.Failed && slot.State != OpenWorldChunkState.Loading).ToList())
        {
            FlushBeforeEviction(); // A failed slot is dropped at once; the next want loads it again (TAE8959).
            RemoveSlot(failed);
        }
    }

    private static CriticalPriority PriorityOf(ChunkPriority priority) => priority == ChunkPriority.Now ? CriticalPriority.Now : CriticalPriority.Ahead;

    /// <summary>
    /// Applies a Chunk's persistent Entities as loaded (§11.2): an Entity not in memory is spawned again
    /// (Level entry or networked Prefab); one in memory takes the stored state unless it changed since its
    /// last write or a Player owns it.
    /// </summary>
    private void ApplyChunkEntities(IReadOnlyList<PersistedEntity> states)
    {
        var apply = new List<PersistedEntity>();
        foreach (var state in states)
        {
            if (EntityByStableId(state.StableId) is { } existing)
            {
                // Never written and not spawned by this load (a place op of the Chunk's layer): changed in memory.
                var dirty = _queuedEntityTicks.TryGetValue(state.StableId, out var queued) ? LastChangeTick(existing) > queued : existing.SpawnTick != ServerTick;
                if (existing.OwnerPlayerId == 0 && !dirty)
                {
                    apply.Add(state);
                }

                continue;
            }

            var settings = LevelInfo.NetworkedEntities.FirstOrDefault(entry => entry.StableId == state.StableId)?.Settings ?? PrefabNetworkingOf(state.Prefab);
            if (settings is { Persist: true } && SpawnNetworked(state.StableId, state.Prefab, state.Position, state.Rotation, settings, state.Components, CurrentTimeMs) is not null)
            {
                apply.Add(state);
            }
        }

        ApplyPersistedStates(apply);
        foreach (var state in apply)
        {
            _queuedEntityTicks[state.StableId] = ServerTick; // As stored: clean until it changes.
        }
    }
}
