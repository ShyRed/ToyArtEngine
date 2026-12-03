using ToyArtEngine.Server.OpenWorld;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// What an Open World Room publishes for other threads (M13 §11.4): its Active and Idle slot counts
/// every Tick, and the status of every slot (World Map, <c>GET /api/worlds/{worldId}/chunks</c>) once
/// per second or when a slot changed state.
/// </summary>
internal sealed partial class Room
{
    private volatile IReadOnlyList<OpenWorldChunkStatus> _publishedSlots = [];
    private int _publishedSlotCount = -1;
    private int _publishedChanges;
    private int _slotChanges;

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
        var due = _slots.Count != _publishedSlotCount || _slotChanges != _publishedChanges || ServerTick % (uint)Math.Max(1, _settings.TickRateHz) == 0;
        if (!due)
        {
            return;
        }

        _publishedSlotCount = _slots.Count;
        _publishedChanges = _slotChanges;
        _publishedSlots = [.. _slots.Values.OrderBy(slot => slot.Chunk.X).ThenBy(slot => slot.Chunk.Z).Select(StatusOf)];
    }

    private OpenWorldChunkStatus StatusOf(OpenWorld.Internal.ChunkSlot slot)
    {
        var versions = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var step in slot.Critical?.Outputs ?? [])
        {
            versions[step.StepId] = step.GeneratorVersion;
        }

        var layer = slot.StoreLoaded && !slot.Failed ? ChunkEditLayers.Resync(slot.Chunk, 0) : null;
        return new OpenWorldChunkStatus(
            slot.Chunk, slot.State, slot.Revision, layer?.LastSeq ?? 0, layer?.CompactedThrough ?? 0, layer?.Ops.Count ?? 0, versions);
    }
}
