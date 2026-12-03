namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The per-member send budgets (M13 §15, NET-19, ADR 0091) of Rooms and Open World Rooms alike: each
/// member's Snapshot bucket is refilled before its Snapshot is built and charged once it was enqueued;
/// Chunk replies are charged to the member's own reply bucket (<c>OpenWorld:ChunkBytesPerSecond</c>),
/// never to the Snapshot one. <c>Realtime:Bandwidth:Enabled = false</c> turns both off and sends every
/// due update and reply (M12 behaviour).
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

    /// <summary>Charges a Chunk reply to the member's reply budget (never to the Snapshot budget).</summary>
    /// <param name="member">The member.</param>
    /// <param name="kind">The message kind for <c>toyart.realtime.bytes_sent</c>.</param>
    /// <param name="bytes">The estimated size.</param>
    private void ChargeReply(RoomMember member, string kind, int bytes)
    {
        _metrics.RecordBytesSent(kind, bytes);
        if (_settings.OpenWorld.BandwidthEnabled)
        {
            member.ReplyBudget.Spend(bytes);
        }
    }
}
