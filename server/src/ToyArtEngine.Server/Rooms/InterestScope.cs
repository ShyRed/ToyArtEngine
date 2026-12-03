namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The relevant Entities of one member in one Tick (Interest Management, M10 §7.1) with their
/// relevance tier (M13 §15, ADR 0091); reused every Tick.
/// </summary>
internal sealed class InterestScope
{
    /// <summary>Net Ids within the interest radius of the member's Player Character.</summary>
    public HashSet<uint> Relevant { get; } = [];

    /// <summary>The Chebyshev Chunk distance of every relevant Net Id from the member's centre (nearest first when the budget is short).</summary>
    public Dictionary<uint, int> Distance { get; } = [];

    /// <summary>Relevant Net Ids whose tier is not due this Tick: their updates wait (spawns, despawns and owner changes never do).</summary>
    public HashSet<uint> Delayed { get; } = [];

    /// <summary>Forgets the last Tick's Entities.</summary>
    public void Clear()
    {
        Relevant.Clear();
        Distance.Clear();
        Delayed.Clear();
    }

    /// <summary>
    /// True when an Entity at Chunk distance <paramref name="distance"/> gets its update in Tick
    /// <paramref name="serverTick"/>: every Tick at distance ≤ 1, every <paramref name="farInterval"/>-th
    /// Tick at distance 2, every <paramref name="distantInterval"/>-th Tick beyond (ADR 0091).
    /// </summary>
    /// <param name="distance">The Chebyshev Chunk distance.</param>
    /// <param name="serverTick">The Tick.</param>
    /// <param name="farInterval">The far tier's interval (<c>Realtime:FarUpdateInterval</c>).</param>
    /// <param name="distantInterval">The distant tier's interval (<c>Realtime:DistantUpdateInterval</c>).</param>
    /// <returns>Whether the update is due.</returns>
    public static bool IsDue(int distance, uint serverTick, int farInterval, int distantInterval)
    {
        if (distance < Room.FarTierDistance)
        {
            return true;
        }

        var interval = distance == Room.FarTierDistance ? farInterval : distantInterval;
        return serverTick % (uint)Math.Max(1, interval) == 0;
    }
}
