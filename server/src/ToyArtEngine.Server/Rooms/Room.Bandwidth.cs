namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The per-member send budget (M13 §15, NET-19, ADR 0091) of Rooms and Open World Rooms alike: each
/// member's token bucket is refilled before its Snapshot is built, the Snapshot is charged once it was
/// enqueued, and Chunk replies draw from what is left. <c>Realtime:Bandwidth:Enabled = false</c> sends
/// every due update (M12 behaviour).
/// </summary>
internal sealed partial class Room
{
    /// <summary>The member's budget refilled for this Tick, or null when the budget is off.</summary>
    private SendBudget? BudgetOf(RoomMember member, long nowMs)
    {
        if (!_settings.OpenWorld.BandwidthEnabled)
        {
            return null;
        }

        var budget = member.Budget;
        budget.Refill(nowMs, _settings.OpenWorld.BandwidthBytesPerSecond);
        budget.Planned = 0;
        budget.Deferred = 0;
        return budget;
    }

    /// <summary>Charges the enqueued Snapshot and records what it deferred and cost.</summary>
    private void OnSnapshotSent(SendBudget? budget)
    {
        if (budget is null)
        {
            return;
        }

        _metrics.RecordBytesSent("snapshot", budget.Planned);
        if (budget.Deferred > 0)
        {
            _metrics.RecordBandwidthDeferred(budget.Deferred);
        }

        budget.CommitPlanned();
    }

    /// <summary>Charges a Chunk reply to the member's budget after its next Snapshot (replies are paced per Tick).</summary>
    /// <param name="member">The member.</param>
    /// <param name="kind">The message kind for <c>toyart.realtime.bytes_sent</c>.</param>
    /// <param name="bytes">The estimated size.</param>
    private void ChargeReply(RoomMember member, string kind, int bytes)
    {
        _metrics.RecordBytesSent(kind, bytes);
        if (_settings.OpenWorld.BandwidthEnabled)
        {
            member.Budget.SpendReply(bytes);
        }
    }
}
