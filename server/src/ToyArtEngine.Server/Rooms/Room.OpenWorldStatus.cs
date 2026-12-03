using ToyArtEngine.Server.OpenWorld;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// What an Open World Room publishes for other threads (M13 §11.4): its Active and Idle slot counts
/// every Tick, and the status of every slot (World Map, <c>GET /api/worlds/{worldId}/chunks</c>) once
/// per second, and sooner after a slot was added, removed or changed state, but never more often than
/// every <c>slots / 64</c> Ticks: building it sorts every slot, so churn in a large Room must not
/// rebuild it every Tick (about 64 slot statuses per Tick on average at most).
/// </summary>
internal sealed partial class Room
{
    private volatile IReadOnlyList<OpenWorldChunkStatus> _publishedSlots = [];
    private long _publishedAtTick = long.MinValue;
    private bool _slotsChanged;

    /// <summary>The status of every Chunk slot as of a recent Tick (any thread).</summary>
    internal IReadOnlyList<OpenWorldChunkStatus> PublishedSlots => _publishedSlots;

    private void PublishSlots()
    {
        var active = 0;
        var idle = 0;
        foreach (var slot in _slots.Values)
        {
            active += slot.State == OpenWorldChunkState.Active ? 1 : 0;
            idle += slot.State == OpenWorldChunkState.Idle ? 1 : 0;
        }

        ActiveChunkCount = active;
        IdleChunkCount = idle;
        var interval = Math.Max(1, _settings.TickRateHz);
        var since = _publishedAtTick == long.MinValue ? long.MaxValue : (long)ServerTick - _publishedAtTick;
        var due = since >= interval || (_slotsChanged && since >= Math.Min(interval, _slots.Count / 64));
        if (!due)
        {
            return;
        }

        _publishedAtTick = ServerTick;
        _slotsChanged = false;
        _publishedSlots = [.. _slots.Values.OrderBy(slot => slot.Chunk.X).ThenBy(slot => slot.Chunk.Z).Select(StatusOf)];
    }

    private OpenWorldChunkStatus StatusOf(OpenWorld.Internal.ChunkSlot slot)
    {
        var versions = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var step in slot.Critical?.Outputs ?? [])
        {
            versions[step.StepId] = step.GeneratorVersion;
        }

        if (!slot.StoreLoaded || slot.Failed)
        {
            return new OpenWorldChunkStatus(slot.Chunk, slot.State, slot.Revision, 0, 0, 0, versions);
        }

        var chunk = slot.Chunk;
        return new OpenWorldChunkStatus(
            chunk, slot.State, slot.Revision, EditLayerData.LastSeq(chunk), EditLayerData.CompactedThrough(chunk), EditLayerData.OpsOf(chunk).Count, versions);
    }
}
