using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld.Internal;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Generator Version upgrade reaching a running Open World Room (M13 contract §14.3): the slot of
/// the upgraded Chunk takes the new Critical Data and revision, and every member subscribed to it gets
/// <c>CriticalData</c> at the new revision. Their clients reapply the Chunk's Edit Layer (terrain
/// deltas included) on the new heights. Room thread only.
/// </summary>
internal sealed partial class Room
{
    partial void ReplaceChunkCritical(ChunkUpgradedCommand command)
    {
        if (!_slots.TryGetValue(command.Chunk, out var slot) || !slot.CriticalDone || slot.Failed)
        {
            return; // Not loaded here (the next load reads the new pins and revision) or failed (dropped soon).
        }

        var data = ChunkCriticalData(command.Chunk, command.Revision, command.Result);
        if (ProtocolValidation.Validate(data) is { } problem)
        {
            var error = ServerErrors.InvalidCriticalData("(every critical step)", command.Result.Recipe, $"its CriticalData breaks the wire limits: {problem}");
            CriticalRoomsLog.GenerationFailed(_logger, error.Code, Id, command.Result.Recipe, command.Chunk.X, command.Chunk.Z, error.What);
            return;
        }

        SetSlotCritical(slot, command.Revision, command.Result, data);
        _slotChanges++;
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
