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
/// <c>MaxChunkRepliesPerTick</c> replies, drawing from the member's own reply budget of
/// <c>ChunkBytesPerSecond</c>, never from the Snapshot budget (one <c>now</c> reply per Tick while the
/// reply debt stays below one second of the rate); a want whose slot is Loading waits without blocking the others.
/// </summary>
internal sealed partial class Room
{
    private readonly List<ChunkKey> _distantWants = [];
    private readonly List<QueuedChunkWant> _servingOrder = [];
    private readonly WantOrder _wantOrder = new();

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
            TryEnsureRequestedSlot(member, chunk, PriorityOf(queued.Priority));
            _metrics.RecordOpenWorldRequest("merged");
            return;
        }

        if (member.ChunkQueue.Count >= options.MaxQueuedRequests)
        {
            RefuseWant(member, client, want, ChunkRefusalReason.QueueFull, ServerErrors.ChunkRequestQueueFull(member.ChunkQueue.Count));
            return;
        }

        member.ChunkQueue[chunk] = new QueuedChunkWant(chunk, want);
        TryEnsureRequestedSlot(member, chunk, PriorityOf(want.Priority));
        _metrics.RecordOpenWorldRequest("queued");
    }

    private void RefuseWant(RoomMember member, IRoomClient client, ChunkWant want, ChunkRefusalReason reason, ToyArtException error)
    {
        OpenWorldLog.ChunkRefused(_logger, error.Code, Id, want.ChunkX, want.ChunkZ, member.Player.PlayerId, error.What);
        _metrics.RecordOpenWorldRequest(reason.ToString());
        client.Send(new ChunkRefused { ChunkX = want.ChunkX, ChunkZ = want.ChunkZ, Detail = want.Detail, Reason = reason, Code = error.Code });
    }

    /// <summary>
    /// Drops queued wants and subscriptions farther than the low-detail radius plus the slack from the
    /// member's centre (§12.2). A dropped want is answered <c>ChunkRefused{outOfRange}</c>, so the client
    /// never waits for a reply that will not come; a dropped subscription needs no message.
    /// </summary>
    private void DropDistantRequests()
    {
        var limit = OpenWorldSetting!.Rings.LowDetail + _settings.OpenWorld.RequestSlack;
        foreach (var member in _members.Values)
        {
            var centre = CentreOf(member);
            _distantWants.Clear();
            foreach (var chunk in member.Subscriptions)
            {
                if (Distance(centre, chunk) > limit)
                {
                    _distantWants.Add(chunk);
                }
            }

            foreach (var chunk in _distantWants)
            {
                member.Subscriptions.Remove(chunk);
            }

            _distantWants.Clear();
            var client = member.Client;
            foreach (var chunk in member.ChunkQueue.Keys)
            {
                if (Distance(centre, chunk) > limit)
                {
                    _distantWants.Add(chunk);
                }
            }

            foreach (var chunk in _distantWants)
            {
                if (member.ChunkQueue.Remove(chunk, out var dropped) && client is not null)
                {
                    RefuseDropped(member, client, dropped, centre, limit);
                }
            }
        }
    }

    private void RefuseDropped(RoomMember member, IRoomClient client, QueuedChunkWant dropped, ChunkKey centre, int limit)
    {
        var error = ServerErrors.ChunkRequestOutOfRange(dropped.Chunk.ToString(), Distance(centre, dropped.Chunk), limit);
        var wire = new ChunkWant { ChunkX = dropped.Chunk.X, ChunkZ = dropped.Chunk.Z, Detail = dropped.Detail, Priority = dropped.Priority };
        RefuseWant(member, client, wire, ChunkRefusalReason.OutOfRange, error);
        if (dropped.AlsoLow)
        {
            var low = new ChunkWant { ChunkX = dropped.Chunk.X, ChunkZ = dropped.Chunk.Z, Detail = ChunkDetail.Low, Priority = dropped.Priority };
            RefuseWant(member, client, low, ChunkRefusalReason.OutOfRange, error);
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
                member.ReplyBudget.Refill(nowMs, options.ChunkBytesPerSecond);
            }

            var ordered = _servingOrder;
            ordered.Clear();
            ordered.AddRange(member.ChunkQueue.Values);
            _wantOrder.Centre = CentreOf(member);
            ordered.Sort(_wantOrder);
            var replies = 0;
            foreach (var want in ordered)
            {
                if (replies >= options.MaxChunkRepliesPerTick)
                {
                    break;
                }

                if (!_slots.TryGetValue(want.Chunk, out var slot))
                {
                    TryEnsureRequestedSlot(member, want.Chunk, PriorityOf(want.Priority)); // New, deferred or evicted meanwhile.
                    continue;
                }

                if (slot.State == OpenWorldChunkState.Loading)
                {
                    continue;
                }

                var starved = replies == 0 && want.Priority == ChunkPriority.Now && member.ReplyBudget.MayForceReply(options.ChunkBytesPerSecond);
                if (options.BandwidthEnabled && !member.ReplyBudget.MayReply && !starved)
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
                    if (want.AlsoLow)
                    {
                        ReplyLow(member, client, want, slot); // A merged low want waits for its summary too.
                    }

                    SetState(slot, OpenWorldChunkState.Active, nowMs); // Subscribed now: editable before the next activity check.
                }
                else
                {
                    ReplyLow(member, client, want, slot);
                }
            }
        }
    }

    /// <summary>
    /// The slot of a requested Chunk (SEC-17): an existing slot is used (a failed one retries when due);
    /// a new one is created only while the Room holds fewer than <c>MaxChunkSlots</c> slots and the
    /// member has a token of <c>ChunkSlotsPerSecond</c> left, so teleporting cannot start unbounded
    /// loads and generations. Otherwise the want stays queued and tries again next Tick.
    /// </summary>
    /// <returns>True when the slot exists or was created.</returns>
    private bool TryEnsureRequestedSlot(RoomMember member, ChunkKey chunk, CriticalPriority priority)
    {
        if (_slots.ContainsKey(chunk))
        {
            EnsureSlot(chunk, priority);
            return true;
        }

        var options = _settings.OpenWorld;
        if (_slots.Count >= options.MaxChunkSlots || !TryTakeSlotToken(member, options))
        {
            return false;
        }

        EnsureSlot(chunk, priority);
        return true;
    }

    private bool TryTakeSlotToken(RoomMember member, OpenWorldRoomSettings options)
    {
        var window = (2 * (OpenWorldSetting!.Rings.LowDetail + options.RequestSlack)) + 1;
        double burst = window * window;
        var nowMs = CurrentTimeMs;
        var tokens = member.SlotTokens < 0 ? burst : member.SlotTokens;
        tokens = Math.Min(burst, tokens + (Math.Max(0, nowMs - member.SlotTokensAtMs) * options.ChunkSlotsPerSecond / 1000.0));
        member.SlotTokensAtMs = nowMs;
        if (tokens < 1)
        {
            member.SlotTokens = tokens;
            return false;
        }

        member.SlotTokens = tokens - 1;
        return true;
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

            var settings = LevelEntity(state.StableId)?.Settings ?? PrefabNetworkingOf(state.Prefab);
            if (settings is { Persist: true } && SpawnNetworked(state.StableId, state.Prefab, state.Position, state.Rotation, settings, state.Components, CurrentTimeMs) is not null)
            {
                apply.Add(state);
                NoteSpawnedFromState(state.StableId);
            }
        }

        ApplyPersistedStates(apply);
        foreach (var state in apply)
        {
            _queuedEntityTicks[state.StableId] = ServerTick; // As stored: clean until it changes.
        }
    }

    /// <summary>Serving order of queued wants (§12.1): <c>now</c> first, then nearest the centre, then by Chunk.</summary>
    private sealed class WantOrder : IComparer<QueuedChunkWant>
    {
        /// <summary>The member's server-known centre.</summary>
        public ChunkKey Centre { get; set; }

        public int Compare(QueuedChunkWant? x, QueuedChunkWant? y)
        {
            ArgumentNullException.ThrowIfNull(x);
            ArgumentNullException.ThrowIfNull(y);
            var byPriority = (x.Priority == ChunkPriority.Now ? 0 : 1).CompareTo(y.Priority == ChunkPriority.Now ? 0 : 1);
            if (byPriority != 0)
            {
                return byPriority;
            }

            var byDistance = Distance(Centre, x.Chunk).CompareTo(Distance(Centre, y.Chunk));
            return byDistance != 0 ? byDistance : x.Chunk.X != y.Chunk.X ? x.Chunk.X.CompareTo(y.Chunk.X) : x.Chunk.Z.CompareTo(y.Chunk.Z);
        }
    }
}
