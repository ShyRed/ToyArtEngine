using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld.Internal;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Generator Version upgrade reaching a running Open World Room (M13 contract §14.3): the slot of
/// the upgraded Chunk takes the new Critical Data and revision, and every member subscribed to it gets
/// <c>CriticalData</c> at the new revision. Their clients reapply the Chunk's Edit Layer (terrain
/// deltas included) on the new heights. An upgrade that arrives while the slot is Loading waits for
/// the load and replaces its result when the upgrade's revision is not older, so a load that read the
/// old pins never keeps them. Room thread only.
/// </summary>
internal sealed partial class Room
{
    partial void ReplaceChunkCritical(ChunkUpgradedCommand command)
    {
        if (!_slots.TryGetValue(command.Chunk, out var slot))
        {
            return; // Not loaded here: the next load reads the new pins and revision.
        }

        if (!slot.CriticalDone)
        {
            if (slot.PendingUpgrade is null || command.Revision >= slot.PendingUpgrade.Revision)
            {
                slot.PendingUpgrade = command; // Applied when the load's Critical Data arrived.
            }

            return;
        }

        if (!slot.Failed && command.Revision >= slot.Revision)
        {
            ApplyUpgradeToSlot(slot, command);
        }
    }

    /// <summary>Puts an upgrade's Critical Data into a loaded slot and pushes it to the Chunk's subscribers.</summary>
    private void ApplyUpgradeToSlot(ChunkSlot slot, ChunkUpgradedCommand command)
    {
        var data = ChunkCriticalData(command.Chunk, command.Revision, command.Result);
        if (ProtocolValidation.Validate(data) is { } problem)
        {
            var error = ServerErrors.InvalidCriticalData("(every critical step)", command.Result.Recipe, $"its CriticalData breaks the wire limits: {problem}");
            CriticalRoomsLog.GenerationFailed(_logger, error.Code, Id, command.Result.Recipe, command.Chunk.X, command.Chunk.Z, error.What);
            return;
        }

        SetSlotCritical(slot, command.Revision, command.Result, data);
        _terrainSums.Remove(command.Chunk);
        _slotsChanged = true;
        foreach (var member in _members.Values)
        {
            if (member.Subscriptions.Contains(command.Chunk) && member.Client is { } client)
            {
                client.Send(data);
                ChargeReply(member, "criticalData", WireSize.Of(data));
            }
        }
    }
}
